//! A made-up folder of several projects, for the unit tests and the timing example; each names the
//! layout's types at its root.

use std::collections::HashMap;

use crate::{
    AreaPx, Capability, DialModel, Domain, DomainFlow, Frame, Ground, LayoutTokens, Title,
};

pub(crate) const TOKENS: LayoutTokens = LayoutTokens {
    cap_spacing: 36.0,
    domain_clearance: 58.0,
    cluster_gap: 56.0,
    hub_clearance: 110.0,
    aspect: 1.6,
    element_pitch: 13.0,
    element_hole: 22.0,
    orphan_pitch: 22.0,
    flow_weight: 0.6,
    anchor_weight: 0.12,
    anchor_reach: 3.0,
    domain_iterations: 400,
    capability_iterations: 240,
    relax_rounds: 60,
    title_drop_px: 46.0,
    title_half_px: 84.0,
    project_channel_px: 96.0,
    project_block_air_px: 56.0,
    project_held_px: 64.0,
};

pub(crate) struct Folder {
    pub model: DialModel,
    pub order: Vec<String>,
    pub frame: Frame,
}

/// The same folder with every domain round one mark, as before each project had its own ground.
pub(crate) fn as_one_ground(folder: &Folder) -> Folder {
    Folder {
        model: DialModel {
            grounds: Vec::new(),
            first_leads: false,
            ..folder.model.clone()
        },
        order: folder.order.clone(),
        frame: folder.frame.clone(),
    }
}

/// Folders of many small or equal projects, and how much smaller each may draw than as one ground.
pub(crate) fn many_projects() -> Vec<(&'static str, Folder, f64)> {
    let of = |count: usize, domains: usize, capabilities: usize| -> Vec<(String, Vec<usize>)> {
        (0..count)
            .map(|k| (format!("p{k:02}"), vec![capabilities; domains]))
            .collect()
    };
    let with = |projects: Vec<(String, Vec<usize>)>| {
        let sizes: Vec<(&str, Vec<usize>)> = (projects.iter())
            .map(|(name, sizes)| (name.as_str(), sizes.clone()))
            .collect();
        folder_of(&sizes)
    };
    let mut beside_a_large = of(10, 2, 3);
    beside_a_large.insert(0, ("main".to_string(), vec![4; 8]));
    vec![
        ("6 of 2x3", with(of(6, 2, 3)), 1.0),
        ("12 of 2x3", with(of(12, 2, 3)), 1.0),
        ("20 of 2x3", with(of(20, 2, 3)), 1.0),
        ("8x4 and 10 of 2x3", with(beside_a_large), 1.0),
        ("30 of 3x3", with(of(30, 3, 3)), 1.15),
        ("50 of 4x3", with(of(50, 4, 3)), 1.0),
    ]
}

/// A folder of `projects`, each its name and how many capabilities each of its domains holds;
/// every capability holds two elements and every domain needs the one before it.
pub(crate) fn folder_of(projects: &[(&str, Vec<usize>)]) -> Folder {
    let mut model = DialModel::default();
    let mut order = Vec::new();
    let title = |half_width_px, top_px, bottom_px| Title {
        half_width_px,
        top_px,
        bottom_px,
    };
    let mut titles = HashMap::new();
    let mut compact = HashMap::new();
    for (project, sizes) in projects {
        let ids: Vec<String> = (0..sizes.len())
            .map(|d| format!("{project}/d{d}"))
            .collect();
        titles.insert(project.to_string(), title(60.0, -72.0, 16.0));
        compact.insert(project.to_string(), title(60.0, -72.0, 16.0));
        for (d, (id, &capabilities)) in ids.iter().zip(sizes).enumerate() {
            let own: Vec<String> = (0..capabilities).map(|c| format!("{id}/c{c}")).collect();
            model.capabilities.extend(own.iter().map(|c| Capability {
                id: c.clone(),
                element_ids: vec![format!("{c}/e0"), format!("{c}/e1")],
            }));
            model.domains.push(Domain {
                id: id.clone(),
                capability_ids: own,
                direct_element_ids: Vec::new(),
            });
            if let Some(before) = d.checked_sub(1).and_then(|b| ids.get(b)) {
                model.flows.push(DomainFlow {
                    a: before.clone(),
                    b: id.clone(),
                    total: 1.0,
                });
            }
            titles.insert(id.clone(), title(84.0, 26.0, 64.0));
            compact.insert(id.clone(), title(50.0, 26.0, 44.0));
        }
        order.extend(ids.iter().cloned());
        model.grounds.push(Ground {
            project_id: Some(project.to_string()),
            domain_ids: ids,
        });
    }
    let holds = |(_, sizes): &(&str, Vec<usize>)| -> usize {
        sizes.iter().map(|capabilities| 1 + 3 * capabilities).sum()
    };
    let all: usize = projects.iter().map(holds).sum();
    model.first_leads = projects.first().map_or(0, holds) * 3 >= all * 2;
    model.project_id = projects.first().map(|(id, _)| (*id).to_string());
    if projects.len() < 2 {
        model.grounds.clear();
        model.first_leads = false;
    }
    Folder {
        model,
        order,
        frame: Frame {
            area_px: Some(AreaPx {
                width: 1100.0,
                height: 780.0,
            }),
            titles,
            compact_titles: Some(compact),
            cap_disc_px: 6.0,
            hub_px: 48.0,
        },
    }
}
