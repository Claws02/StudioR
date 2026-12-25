use rbx_dom_weak::{types::Variant, WeakDom};
use std::{collections::BTreeMap, fs};

fn read(path: &str) -> Result<WeakDom, String> {
    let bytes = fs::read(path).map_err(|e| e.to_string())?;
    if bytes.starts_with(b"<roblox!") {
        rbx_binary::from_reader(bytes.as_slice()).map_err(|e| e.to_string())
    } else {
        rbx_xml::from_reader(bytes.as_slice(), rbx_xml::DecodeOptions::new().property_behavior(rbx_xml::DecodePropertyBehavior::ReadUnknown)).map_err(|e| e.to_string())
    }
}

/// One line per instance: position in the tree, class, name, and every property as text.
fn dump(dom: &WeakDom) -> Vec<serde_json::Value> {
    let mut place = BTreeMap::new();
    let mut order = vec![];
    fn mark(dom: &WeakDom, r: rbx_dom_weak::types::Ref, at: String, place: &mut BTreeMap<String, String>, order: &mut Vec<(String, rbx_dom_weak::types::Ref)>) {
        place.insert(r.to_string(), at.clone());
        order.push((at.clone(), r));
        for (i, c) in dom.get_by_ref(r).unwrap().children().iter().enumerate() {
            mark(dom, *c, format!("{at}/{i}"), place, order);
        }
    }
    mark(dom, dom.root_ref(), String::new(), &mut place, &mut order);
    order
        .iter()
        .skip(1)
        .map(|(at, r)| {
            let inst = dom.get_by_ref(*r).unwrap();
            let props: BTreeMap<String, String> = inst
                .properties
                .iter()
                .map(|(k, v)| {
                    let text = match v {
                        Variant::Ref(t) => format!("Ref {}", place.get(&t.to_string()).cloned().unwrap_or_else(|| "none".into())),
                        other => format!("{other:?}"),
                    };
                    (k.to_string(), text)
                })
                .collect();
            serde_json::json!({ "at": at, "class": inst.class.as_str(), "name": inst.name, "props": props })
        })
        .collect()
}

fn main() {
    for path in std::env::args().skip(1) {
        match read(&path) {
            Ok(dom) => println!("{}", serde_json::json!({ "file": path, "ok": true, "instances": dump(&dom) })),
            Err(e) => println!("{}", serde_json::json!({ "file": path, "ok": false, "error": e })),
        }
    }
}
