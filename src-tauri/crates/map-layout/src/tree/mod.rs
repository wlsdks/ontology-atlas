//! The tree view: the containment as a preorder tree with synthetic forks (`model.rs`), and where
//! each of its nodes stands in the world (`layout.rs`).

mod layout;
mod model;

pub use layout::{lay_out_tree, Sphere, TreeLayout, REST_PITCH};
pub use model::{Adjacency, NodeKind, TreeModel};
