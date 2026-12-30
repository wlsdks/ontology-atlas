use crate::build_output::BuildOutput;

pub(crate) use build_output_clear::{BuildOutputClear, BuildOutputClearInput};

act_door::operations! {
    pub register_typed for BuildOutput;
    fetch build_output_read::BuildOutputRead;
    act build_output_clear::BuildOutputClear;
    fetch build_output_elsewhere::BuildOutputElsewhere;
    act build_output_rule_set::BuildOutputRuleSet;
    fetch build_output_rule_news::BuildOutputRuleNews;
    cue build_output_stop::BuildOutputStop;
}
