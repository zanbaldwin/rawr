use super::File;
use super::context::ExportContext;
use crate::error::{BoxError, Result, batch_failed, one_line};
use crate::output::{Reason, format_error, format_pair_line};
use rawr_extract::Extractor;
use rawr_extract::models::Version;
use rawr_output::Pipe;
use rawr_render::EpubRenderer;
use rawr_render::epub::EpubInput;
use std::process::ExitCode;
use std::sync::Arc;

/// `unresolved` counts the requested works that could not be found.
pub(crate) async fn export(
    mut ctx: ExportContext<'_>,
    works: Vec<(Version, Vec<File>)>,
    unresolved: u64,
) -> Result<ExitCode> {
    let styles = std::mem::take(&mut ctx.styles);
    let renderer = Arc::new(EpubRenderer::new(styles));

    let bar = ctx.output.progress_bar("Exporting");
    bar.set_length(works.len() as u64);
    let mut error_count = unresolved;

    'work: for (version, files) in works {
        let mut selected = None;
        'find: for f in files {
            if ctx.load.exists(&f.path).await.is_ok_and(|b| b) {
                selected = Some(f);
                break 'find;
            }
        }

        let Some(file) = selected else {
            error_count += 1;
            let line = format_pair_line(Reason::Failed, None::<&File>, &version, ctx.fandoms);
            ctx.output.print_to(Pipe::Err, &line);
            bar.inc(1);
            continue 'work;
        };

        match export_one(&ctx, &renderer, &version, &file).await {
            Ok(()) => ctx.output.print_to(Pipe::Out, &format_pair_line(Reason::Added, &file, &version, ctx.fandoms)),
            Err(error) => {
                error_count += 1;
                ctx.output.print_to(Pipe::Err, &format_error(Reason::Failed, file.path.as_str(), one_line(&*error)));
            },
        }
        bar.inc(1);
    }

    bar.finish();

    if error_count > 0 {
        return Err(batch_failed(error_count, "export"));
    }
    Ok(ExitCode::SUCCESS)
}

async fn export_one(
    ctx: &ExportContext<'_>,
    renderer: &Arc<EpubRenderer>,
    version: &Version,
    file: &File,
) -> std::result::Result<(), BoxError> {
    let compressed = ctx.load.read(&file.path).await?;
    let html = file.compression.decompress(&compressed)?;
    let metadata = version.metadata.clone();
    let export_path = ctx.path_generator.generate(version, "epub", None)?;
    let renderer = Arc::clone(renderer);
    let epub_temp = tokio::task::spawn_blocking(move || {
        let chapters = Extractor::from_html(&html).chapters_xhtml();
        renderer.render(&EpubInput { metadata, chapters })
    })
    .await
    .expect("render task panicked")?;
    let epub_bytes = tokio::fs::read(epub_temp.path()).await?;
    ctx.save.write(&export_path, &epub_bytes).await?;
    Ok(())
}
