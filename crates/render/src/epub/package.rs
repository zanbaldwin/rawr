//! EPUB 3 container assembly (OCF zip, package document, navigation).

use super::{wrap_xhtml_body, xml_escape};
use crate::error::{ErrorKind, Result};
use exn::ResultExt;
use std::io::{Cursor, Write};
use time::Date;
use zip::write::SimpleFileOptions;
use zip::{CompressionMethod, DateTime, ZipWriter};

const NAV_HREF: &str = "nav.xhtml";
const NCX_HREF: &str = "toc.ncx";
const CSS_HREF: &str = "stylesheet.css";
const XHTML_MIME: &str = "application/xhtml+xml";
/// Vocabulary prefixes for non-reserved `meta` properties in the OPF.
const PREFIXES: &str = "bookorbit: https://bookorbit.app/metadata/1.0/ calibre: https://calibre-ebook.com";

const CONTAINER_XML: &str = r#"<?xml version="1.0" encoding="utf-8"?>
<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container">
<rootfiles>
<rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/>
</rootfiles>
</container>"#;

/// One XHTML content document in reading order.
pub(crate) struct Item {
    pub href: String,
    pub title: String,
    pub xhtml: String,
    /// EPUB 3 structural semantics `epub:type` for the landmarks nav.
    pub landmark: Option<&'static str>,
}

/// Everything needed to write one EPUB 3 publication.
pub(crate) struct Package {
    pub uid: String,
    pub title: String,
    pub lang: String,
    /// Pre-rendered children of the OPF `<metadata>` element.
    pub metadata: String,
    pub stylesheet: Option<Vec<u8>>,
    pub items: Vec<Item>,
    /// Spine position of the navigation document, when it is shown to the reader.
    pub nav_position: Option<usize>,
    pub toc_title: String,
    pub modified: Date,
}

/// A spine entry, either a content item or the navigation document.
struct Entry<'a> {
    href: &'a str,
    title: &'a str,
    landmark: Option<&'static str>,
}

impl Package {
    pub(crate) fn write(&self, writer: &mut impl Write) -> Result<()> {
        let mut zip = ZipWriter::new(Cursor::new(Vec::new()));
        let timestamp = zip_timestamp(self.modified);
        let stored =
            SimpleFileOptions::default().compression_method(CompressionMethod::Stored).last_modified_time(timestamp);
        let deflated =
            SimpleFileOptions::default().compression_method(CompressionMethod::Deflated).last_modified_time(timestamp);

        let mut add = |path: &str, options: SimpleFileOptions, bytes: &[u8]| -> Result<()> {
            zip.start_file(path, options).or_raise(|| ErrorKind::EpubGeneration)?;
            zip.write_all(bytes).or_raise(|| ErrorKind::EpubGeneration)
        };
        add("mimetype", stored, b"application/epub+zip")?;
        add("META-INF/container.xml", deflated, CONTAINER_XML.as_bytes())?;
        add("OEBPS/content.opf", deflated, self.opf().as_bytes())?;
        add(&format!("OEBPS/{NAV_HREF}"), deflated, self.nav().as_bytes())?;
        add(&format!("OEBPS/{NCX_HREF}"), deflated, self.ncx().as_bytes())?;
        if let Some(css) = &self.stylesheet {
            add(&format!("OEBPS/{CSS_HREF}"), deflated, css)?;
        }
        for item in &self.items {
            add(&format!("OEBPS/{}", item.href), deflated, item.xhtml.as_bytes())?;
        }

        let bytes = zip.finish().or_raise(|| ErrorKind::EpubGeneration)?.into_inner();
        writer.write_all(&bytes).or_raise(|| ErrorKind::Io)
    }

    /// Reading order: content items with the navigation document spliced in
    /// at [`nav_position`](Self::nav_position), if any.
    fn spine(&self) -> Vec<Entry<'_>> {
        let mut entries: Vec<Entry<'_>> = self
            .items
            .iter()
            .map(|item| Entry {
                href: &item.href,
                title: &item.title,
                landmark: item.landmark,
            })
            .collect();
        if let Some(position) = self.nav_position {
            let nav = Entry {
                href: NAV_HREF,
                title: &self.toc_title,
                landmark: Some("toc"),
            };
            entries.insert(position.min(entries.len()), nav);
        }
        entries
    }

    fn opf(&self) -> String {
        let mut manifest = format!(
            "<item id=\"nav\" href=\"{NAV_HREF}\" media-type=\"{XHTML_MIME}\" properties=\"nav\"/>\n\
             <item id=\"ncx\" href=\"{NCX_HREF}\" media-type=\"application/x-dtbncx+xml\"/>\n"
        );
        if self.stylesheet.is_some() {
            manifest.push_str(&format!("<item id=\"css\" href=\"{CSS_HREF}\" media-type=\"text/css\"/>\n"));
        }
        for item in &self.items {
            manifest.push_str(&format!(
                "<item id=\"{}\" href=\"{}\" media-type=\"{XHTML_MIME}\"/>\n",
                item_id(&item.href),
                xml_escape(&item.href)
            ));
        }
        let spine: String =
            self.spine().iter().map(|entry| format!("<itemref idref=\"{}\"/>\n", item_id(entry.href))).collect();
        format!(
            r#"<?xml version="1.0" encoding="utf-8"?>
<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="pub-id" xml:lang="{lang}" prefix="{PREFIXES}">
<metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
{metadata}</metadata>
<manifest>
{manifest}</manifest>
<spine toc="ncx">
{spine}</spine>
</package>"#,
            lang = xml_escape(&self.lang),
            metadata = self.metadata,
        )
    }

    fn nav(&self) -> String {
        let spine = self.spine();
        let toc: String = spine
            .iter()
            .map(|entry| format!("<li><a href=\"{}\">{}</a></li>\n", xml_escape(entry.href), xml_escape(entry.title)))
            .collect();
        let landmarks: String = spine
            .iter()
            .filter_map(|entry| {
                entry.landmark.map(|kind| {
                    format!(
                        "<li><a epub:type=\"{kind}\" href=\"{}\">{}</a></li>\n",
                        xml_escape(entry.href),
                        xml_escape(entry.title)
                    )
                })
            })
            .collect();
        let body = format!(
            "<nav epub:type=\"toc\" id=\"toc\">\n<h1>{title}</h1>\n<ol>\n{toc}</ol>\n</nav>\n\
             <nav epub:type=\"landmarks\" id=\"landmarks\" hidden=\"\">\n<ol>\n{landmarks}</ol>\n</nav>",
            title = xml_escape(&self.toc_title),
        );
        let css = self.stylesheet.as_ref().map(|_| CSS_HREF);
        wrap_xhtml_body(&body, &self.toc_title, css, &self.lang)
    }

    fn ncx(&self) -> String {
        let nav_points: String = self
            .spine()
            .iter()
            .enumerate()
            .map(|(index, entry)| {
                let order = index + 1;
                format!(
                    "<navPoint id=\"navpoint-{order}\" playOrder=\"{order}\">\
                     <navLabel><text>{}</text></navLabel><content src=\"{}\"/></navPoint>\n",
                    xml_escape(entry.title),
                    xml_escape(entry.href)
                )
            })
            .collect();
        format!(
            r#"<?xml version="1.0" encoding="utf-8"?>
<ncx xmlns="http://www.daisy.org/z3986/2005/ncx/" version="2005-1" xml:lang="{lang}">
<head>
<meta name="dtb:uid" content="{uid}"/>
<meta name="dtb:depth" content="1"/>
<meta name="dtb:totalPageCount" content="0"/>
<meta name="dtb:maxPageNumber" content="0"/>
</head>
<docTitle><text>{title}</text></docTitle>
<navMap>
{nav_points}</navMap>
</ncx>"#,
            lang = xml_escape(&self.lang),
            uid = xml_escape(&self.uid),
            title = xml_escape(&self.title),
        )
    }
}

/// Manifest `id` for an internal href (e.g. `chapter_0001.xhtml` → `chapter_0001`).
fn item_id(href: &str) -> String {
    href.strip_suffix(".xhtml").unwrap_or(href).replace('.', "_")
}

/// Fixed entry timestamps keep the archive byte-for-byte reproducible.
fn zip_timestamp(date: Date) -> DateTime {
    u16::try_from(date.year())
        .ok()
        .and_then(|year| DateTime::from_date_and_time(year, date.month() as u8, date.day(), 0, 0, 0).ok())
        .unwrap_or_default()
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Read;
    use time::Month;
    use zip::ZipArchive;

    fn item(href: &str, title: &str, landmark: Option<&'static str>) -> Item {
        Item {
            href: href.to_string(),
            title: title.to_string(),
            xhtml: "<html/>".to_string(),
            landmark,
        }
    }

    fn package(nav_position: Option<usize>) -> Package {
        Package {
            uid: "https://archiveofourown.org/works/1".to_string(),
            title: "Tea & Biscuits".to_string(),
            lang: "en".to_string(),
            metadata: "<dc:title>Tea &amp; Biscuits</dc:title>\n".to_string(),
            stylesheet: Some(b"p {}".to_vec()),
            items: vec![
                item("title_page.xhtml", "Title Page", Some("titlepage")),
                item("chapter_0001.xhtml", "Chapter 1", Some("bodymatter")),
                item("chapter_0002.xhtml", "Chapter 2", None),
            ],
            nav_position,
            toc_title: "Contents".to_string(),
            modified: Date::from_calendar_date(2024, Month::June, 15).unwrap(),
        }
    }

    fn written(package: &Package) -> Vec<u8> {
        let mut bytes = Vec::new();
        package.write(&mut bytes).unwrap();
        bytes
    }

    fn entry(bytes: &[u8], name: &str) -> String {
        let mut archive = ZipArchive::new(Cursor::new(bytes)).unwrap();
        let mut contents = String::new();
        archive.by_name(name).unwrap().read_to_string(&mut contents).unwrap();
        contents
    }

    #[test]
    fn mimetype_is_first_and_stored() {
        let bytes = written(&package(None));
        let mut archive = ZipArchive::new(Cursor::new(bytes.as_slice())).unwrap();
        let first = archive.by_index(0).unwrap();
        assert_eq!(first.name().unwrap(), "mimetype");
        assert_eq!(first.compression(), CompressionMethod::Stored);
        assert!(first.extra_data().is_none_or(|data| data.is_empty()));
        assert_eq!(&bytes[30..38], b"mimetype");
        assert_eq!(&bytes[38..58], b"application/epub+zip");
    }

    #[test]
    fn archive_contains_all_parts() {
        let bytes = written(&package(None));
        let archive = ZipArchive::new(Cursor::new(bytes.as_slice())).unwrap();
        let names: Vec<_> = archive.file_names().map(|n| n.unwrap()).collect();
        for name in [
            "META-INF/container.xml",
            "OEBPS/content.opf",
            "OEBPS/nav.xhtml",
            "OEBPS/toc.ncx",
            "OEBPS/stylesheet.css",
            "OEBPS/title_page.xhtml",
            "OEBPS/chapter_0001.xhtml",
            "OEBPS/chapter_0002.xhtml",
        ] {
            assert!(names.iter().any(|n| n == name), "missing {name}");
        }
    }

    #[test]
    fn opf_manifest_and_spine_without_visible_nav() {
        let opf = entry(&written(&package(None)), "OEBPS/content.opf");
        assert!(opf.contains(
            r#"<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="pub-id" xml:lang="en" prefix="bookorbit: https://bookorbit.app/metadata/1.0/ calibre: https://calibre-ebook.com">"#
        ));
        assert!(opf.contains("<dc:title>Tea &amp; Biscuits</dc:title>"));
        assert!(
            opf.contains(r#"<item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>"#)
        );
        assert!(opf.contains(r#"<item id="css" href="stylesheet.css" media-type="text/css"/>"#));
        assert!(
            opf.contains(r#"<item id="chapter_0001" href="chapter_0001.xhtml" media-type="application/xhtml+xml"/>"#)
        );
        assert!(opf.contains(
            "<spine toc=\"ncx\">\n<itemref idref=\"title_page\"/>\n<itemref idref=\"chapter_0001\"/>\n<itemref idref=\"chapter_0002\"/>\n</spine>"
        ));
    }

    #[test]
    fn visible_nav_is_spliced_into_spine_toc_and_landmarks() {
        let bytes = written(&package(Some(1)));
        let opf = entry(&bytes, "OEBPS/content.opf");
        assert!(
            opf.contains(
                "<itemref idref=\"title_page\"/>\n<itemref idref=\"nav\"/>\n<itemref idref=\"chapter_0001\"/>"
            )
        );
        let nav = entry(&bytes, "OEBPS/nav.xhtml");
        assert!(nav.contains(
            "<li><a href=\"title_page.xhtml\">Title Page</a></li>\n<li><a href=\"nav.xhtml\">Contents</a></li>"
        ));
        assert!(nav.contains(r#"<li><a epub:type="toc" href="nav.xhtml">Contents</a></li>"#));
        assert!(nav.contains(r#"<li><a epub:type="bodymatter" href="chapter_0001.xhtml">Chapter 1</a></li>"#));
        let ncx = entry(&bytes, "OEBPS/toc.ncx");
        assert!(ncx.contains(r#"<navPoint id="navpoint-2" playOrder="2"><navLabel><text>Contents</text></navLabel><content src="nav.xhtml"/></navPoint>"#));
        assert!(ncx.contains("<docTitle><text>Tea &amp; Biscuits</text></docTitle>"));
    }

    #[test]
    fn stylesheet_omitted_when_absent() {
        let bytes = written(&Package { stylesheet: None, ..package(None) });
        assert!(!entry(&bytes, "OEBPS/content.opf").contains("stylesheet.css"));
        assert!(!entry(&bytes, "OEBPS/nav.xhtml").contains("stylesheet.css"));
    }

    #[test]
    fn output_is_reproducible() {
        assert_eq!(written(&package(Some(1))), written(&package(Some(1))));
    }
}
