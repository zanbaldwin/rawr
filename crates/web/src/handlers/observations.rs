//! `POST /api/v1/observations` — append the addon's stats observations.
//!
//! The whole batch is validated before anything is stored, so a client
//! that gets a 4xx can hold the batch without a partial write.

use crate::dto::{MAX_OBSERVATIONS_PER_REQUEST, ObservationBatch, ObservationsReceipt};
use crate::error::{ErrorKind, WebError};
use crate::state::AppState;
use axum::Json;
use axum::extract::State;
use exn::ResultExt;

pub async fn record(
    State(state): State<AppState>,
    Json(batch): Json<ObservationBatch>,
) -> std::result::Result<Json<ObservationsReceipt>, WebError> {
    if batch.observations.len() > MAX_OBSERVATIONS_PER_REQUEST {
        return Err(exn::Exn::new(ErrorKind::TooManyObservations).into());
    }
    let observations = batch.observations.iter().map(|o| o.to_model()).collect::<crate::error::Result<Vec<_>>>()?;
    let summary = state.stats.insert_observations(&observations).await.or_raise(|| ErrorKind::Stats)?;
    Ok(Json(ObservationsReceipt {
        accepted: u32::try_from(summary.accepted).or_raise(|| ErrorKind::Stats)?,
        duplicates: u32::try_from(summary.duplicates).or_raise(|| ErrorKind::Stats)?,
    }))
}
