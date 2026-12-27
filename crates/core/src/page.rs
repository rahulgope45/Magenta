//! Pages: canvases of their own in one design. They share its tokens and text styles.

use crate::{
    doc::Doc,
    node::Node,
    value::{Id, shown},
};
use serde::{Deserialize, Deserializer, Serialize, de::Error};
use serde_json::Value;
use std::collections::BTreeSet;

/// Every read by an agent names them all, so there is a limit to how many there are and how long their names can be.
pub(crate) const MAX_PAGES: usize = 100;
const MAX_NAME: usize = 100;

/// One canvas.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(deny_unknown_fields)]
pub struct Page {
    /// Never the id of a node too, because both can be the parent of one.
    pub(crate) id: Id,
    #[serde(deserialize_with = "page_name")]
    pub(crate) name: String,
    /// The nodes at the top level, back to front.
    pub(crate) roots: Vec<Id>,
}

impl Page {
    pub fn id(&self) -> &Id {
        &self.id
    }

    pub fn name(&self) -> &str {
        &self.name
    }

    pub fn is_empty(&self) -> bool {
        self.roots.is_empty()
    }
}

/// The name of a page, which people read in a list.
pub(crate) fn page_name<'de, D: Deserializer<'de>>(deserializer: D) -> Result<String, D::Error> {
    let value = Value::deserialize(deserializer)?;
    let name = value
        .as_str()
        .filter(|name| (1..=MAX_NAME).contains(&name.chars().count()));
    name.map(str::to_owned).ok_or_else(|| {
        D::Error::custom(format!(
            "{} is not the name of a page; use 1 to {MAX_NAME} characters",
            shown(&value)
        ))
    })
}

/// The one page of a new design, and of a file from before there were pages. A layer in such a file can have the usual id.
pub(crate) fn first_page(roots: Vec<Id>, taken: impl Fn(&Id) -> bool) -> Page {
    let id = |text: String| Id::try_from(text).expect("letters, digits and -");
    let ids = (1_u64..).map(|n| {
        id(if n == 1 {
            "page-1".to_owned()
        } else {
            format!("page-1-{n}")
        })
    });
    let mut free = ids.filter(|id| !taken(id));
    Page {
        id: free.next().expect("there are more numbers than nodes"),
        name: "Page 1".to_owned(),
        roots,
    }
}

impl Doc {
    /// At least one, in the order of the list.
    pub fn pages(&self) -> &[Page] {
        &self.pages
    }

    /// What is at the top level of a design with one page. Only such a design is drawn and checked: see [`Doc::only`].
    pub(crate) fn roots(&self) -> &[Id] {
        debug_assert_eq!(self.pages.len(), 1, "only one page is drawn at a time");
        &self.pages[0].roots
    }

    /// The design with only this page, to draw it or to check it. All of it if there is no such page.
    #[must_use]
    pub fn only(&self, page: &Id) -> Self {
        let mut doc = self.clone();
        if let Some(page) = self.page(page.as_str()) {
            let inside = self.inside(page);
            doc.nodes.retain(|id, _| inside.contains(id));
            doc.pages = vec![page.clone()];
        }
        doc
    }

    /// The page with this id.
    pub fn page(&self, id: &str) -> Option<&Page> {
        self.pages.iter().find(|page| page.id.as_str() == id)
    }

    /// The page that a node is on, or the page with this id.
    pub fn page_of(&self, id: &str) -> Option<&Page> {
        self.page(id).or_else(|| {
            let (id, _) = self.nodes.iter().find(|(node, _)| node.as_str() == id)?;
            self.pages.iter().find(|page| self.inside(page).contains(id))
        })
    }

    /// The page that looks different than it did before: the open one if it does, or else the first. `None` when all
    /// that there are now look the same.
    pub fn page_changed(&self, before: &Self, open: &Id) -> Option<&Id> {
        let changed = |page: &&Page| {
            before.page(page.id.as_str()).is_none_or(|old| {
                old.roots != page.roots
                    || self
                        .inside(page)
                        .iter()
                        .any(|id| self.nodes.get(id) != before.nodes.get(id))
            })
        };
        let open = self.page(open.as_str()).filter(changed);
        open.or_else(|| self.pages.iter().find(changed)).map(Page::id)
    }

    /// Everything on a page.
    pub(crate) fn inside(&self, page: &Page) -> BTreeSet<Id> {
        let mut left: Vec<&Id> = page.roots.iter().collect();
        let mut found = BTreeSet::new();
        while let Some(id) = left.pop() {
            found.insert(id.clone());
            left.extend(
                self.nodes
                    .get(id)
                    .map_or(&[][..], |node: &std::sync::Arc<Node>| node.children()),
            );
        }
        found
    }

    /// Every page has an id of its own, and there are not too many of them.
    pub(crate) fn check_pages(&self) -> Result<(), String> {
        if self.pages.is_empty() {
            return Err("a design needs at least one page".to_owned());
        }
        if self.pages.len() > MAX_PAGES {
            return Err(format!("a design has at most {MAX_PAGES} pages"));
        }
        let mut seen = BTreeSet::new();
        match self
            .pages
            .iter()
            .find(|page| !seen.insert(&page.id) || self.nodes.contains_key(&page.id))
        {
            Some(Page { id, .. }) => Err(format!("\"{id}\" is the id of a page and of something else")),
            None => Ok(()),
        }
    }

    /// The pages as an agent can choose from them.
    pub(crate) fn list_pages(&self) -> String {
        /// Enough to choose from in a message.
        const FEW: usize = 10;
        let names = self.pages.iter().take(FEW);
        let names: Vec<String> = names.map(|Page { id, name, .. }| format!("{id} ({name})")).collect();
        let more = if self.pages.len() > FEW { ", and more" } else { "" };
        format!("{}{more}", names.join(", "))
    }
}
