//! What Cargo builds left in the worktrees of the open repository: how much of it could go, and a press
//! that clears it.

mod told;

pub(super) use told::{
    BuildOutputFigure, BuildOutputRead, BuildOutputStep, ClearEnding, ClearPhase, ClearedFolder,
    LastBuildOutputClear, NotCleared, WhyNotOffered,
};
