//! `POST /api/v1/observations` — append the addon's stats observations.
//!
//! The whole batch is validated before anything is stored, so a client
//! that gets a 4xx can hold the batch without a partial write.

use crate::dto::{MAX_OBSERVATIONS_PER_REQUEST, ObservationBatch, ObservationsReceipt};
use crate::error::{Error, Result};
use crate::state::AppState;
use axum::Json;
use axum::extract::State;

pub async fn record(
    State(state): State<AppState>,
    Json(batch): Json<ObservationBatch>,
) -> Result<Json<ObservationsReceipt>> {
    if batch.observations.len() > MAX_OBSERVATIONS_PER_REQUEST {
        return Err(Error::TooManyObservations);
    }
    let observations = batch.observations.iter().map(|o| o.to_model()).collect::<Result<Vec<_>>>()?;
    let summary = state.stats.insert_observations(&observations).await.map_err(Error::stats)?;
    Ok(Json(ObservationsReceipt {
        accepted: u32::try_from(summary.accepted).map_err(Error::stats)?,
        duplicates: u32::try_from(summary.duplicates).map_err(Error::stats)?,
    }))
}
