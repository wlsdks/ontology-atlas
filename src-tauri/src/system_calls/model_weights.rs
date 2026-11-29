//! The built-in model's weights reached through a memory map. candle's safe alternative reads
//! the whole file onto the heap first, which would add the model's size (about 1 GB of f16
//! weights) to the app's peak memory for the length of every load.

use candle_core::{DType, Device};
use candle_nn::VarBuilder;
use std::path::Path;

/// A `VarBuilder` over the safetensors at `weights`, mapped rather than read.
pub(crate) fn mapped_safetensors(
    weights: &Path,
    dtype: DType,
    device: &Device,
) -> candle_core::Result<VarBuilder<'static>> {
    // SAFETY: a mapped file must not change while it is mapped. The file sits in the app's own
    // data directory, written once by the app's conversion of a verified download and never
    // written again while the model loads; the mapping is dropped once loading returns.
    unsafe { VarBuilder::from_mmaped_safetensors(&[weights], dtype, device) }
}
