//! `compile_ontology`: the nodes, edges and issues of the vault as one graph, a summary of it by
//! default and its arrays when they are asked for.

use ontology_graph::{COMPILE_PAGE_MAX, CompileRequest, compile_answer};

use super::argument_checks::{
    optional_boolean, optional_non_negative_integer, optional_positive_integer,
};
use crate::answer::ToolOutput;
use crate::arguments::Arguments;
use crate::dispatch::CallContext;
use crate::error::ToolError;

pub fn call(context: &CallContext<'_>, arguments: &Arguments) -> Result<ToolOutput, ToolError> {
    let page_max = Some(COMPILE_PAGE_MAX);
    let request = CompileRequest {
        include_indexes: optional_boolean(arguments, "includeIndexes")?,
        summary: optional_boolean(arguments, "summary")?,
        full: optional_boolean(arguments, "full")?,
        nodes_limit: optional_positive_integer(arguments, "nodesLimit", page_max)?,
        nodes_offset: optional_non_negative_integer(arguments, "nodesOffset", None)?,
        edges_limit: optional_positive_integer(arguments, "edgesLimit", page_max)?,
        edges_offset: optional_non_negative_integer(arguments, "edgesOffset", None)?,
    };
    let graph = context.compiled_graph().read(context)?;
    ToolOutput::json(&compile_answer(&graph, &request))
}
