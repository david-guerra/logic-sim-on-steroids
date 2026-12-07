use crate::{Signal, Simulator};
use serde_json::{json, Value};

fn placement(id: &str, circuit_id: &str) -> Value {
    json!({"id": id, "type": "SUBCIRCUIT", "circuitId": circuit_id})
}

fn wire(source: &str, output: &str, target: &str, input: &str) -> Value {
    json!({"from": {"component": source, "pin": output}, "to": {"component": target, "pin": input}})
}

fn simulate(root: Value, definitions: Value, root_id: Option<&str>) -> Result<Simulator, String> {
    let mut resolved = json!({"root": root, "definitions": definitions});
    if let Some(id) = root_id {
        resolved["rootId"] = json!(id);
    }
    Simulator::from_resolved(serde_json::from_value(resolved).unwrap())
}

fn pass_through() -> Value {
    json!({
        "components": [
            {"id": "out", "type": "INPUT", "initial": 0},
            {"id": "in", "type": "OUTPUT"},
            {"id": "spare", "type": "OUTPUT"}
        ],
        "wires": [wire("out", "out", "in", "in")]
    })
}

#[test]
fn nested_named_pins_project_distinct_signals_and_unwired_pins_read_unknown() {
    let wrapper = json!({
        "components": [
            {"id": "data", "type": "INPUT", "initial": 0},
            {"id": "other", "type": "INPUT", "initial": 0},
            placement("first", "pass"),
            placement("second", "pass"),
            {"id": "value", "type": "OUTPUT"},
            {"id": "unwired", "type": "OUTPUT"},
            {"id": "spare", "type": "OUTPUT"},
            {"id": "independent", "type": "OUTPUT"}
        ],
        "wires": [
            wire("data", "out", "first", "out"),
            wire("first", "in", "value", "in"),
            wire("second", "in", "unwired", "in"),
            wire("first", "spare", "spare", "in"),
            wire("other", "out", "independent", "in")
        ]
    });
    let root = json!({
        "components": [
            {"id": "input", "type": "INPUT", "initial": 1},
            {"id": "zero", "type": "INPUT", "initial": 0},
            placement("nested", "wrapper"),
            {"id": "output", "type": "OUTPUT"}
        ],
        "wires": [
            wire("input", "out", "nested", "data"),
            wire("zero", "out", "nested", "other"),
            wire("nested", "value", "output", "in")
        ]
    });
    let mut sim = simulate(
        root,
        json!({"wrapper": wrapper, "pass": pass_through()}),
        None,
    )
    .unwrap();
    let snapshot = sim.snapshot();
    assert_eq!(snapshot.outputs["output"], Signal::One);
    assert_eq!(snapshot.pin_signals["nested.independent"], Signal::Zero);
    assert_eq!(snapshot.pin_signals["nested.unwired"], Signal::Unknown);
    assert_eq!(snapshot.pin_signals["nested.spare"], Signal::Unknown);
    assert!(!snapshot.signals.contains_key("nested/first/in"));
    assert_eq!(snapshot.pin_signals.len(), 4);
    let inputs = [("input".to_owned(), Signal::Zero)].into();
    assert_eq!(
        sim.update(&inputs, false).unwrap().outputs["output"],
        Signal::Zero
    );
}

#[test]
fn rejects_recursive_and_stateful_references() {
    let root = json!({"components": [placement("part", "child")], "wires": []});
    let indirect = json!({"components": [placement("part", "root")], "wires": []});
    for (definitions, root_id) in [(json!({}), "child"), (json!({"child": indirect}), "root")] {
        assert!(simulate(root.clone(), definitions, Some(root_id))
            .err()
            .unwrap()
            .contains("recursive"));
    }
    for kind in ["CLOCK", "DFF"] {
        let definitions = json!({
            "child": {"components": [{"id": "state", "type": kind}], "wires": []}
        });
        let error = simulate(root.clone(), definitions, None).err().unwrap();
        assert!(
            error.contains("combinational") && error.contains("part/state"),
            "{error}"
        );
    }
}

#[test]
fn rejects_feedback_through_a_pass_through_and_duplicate_drivers() {
    let mut root = json!({
        "components": [placement("part", "pass"), {"id": "data", "type": "INPUT"}],
        "wires": [wire("part", "in", "part", "out")]
    });
    let definitions = json!({"pass": pass_through()});
    let error = simulate(root.clone(), definitions.clone(), None)
        .err()
        .unwrap();
    assert!(
        error.contains("combinational cycle") && error.contains("part/"),
        "{error}"
    );
    root["wires"]
        .as_array_mut()
        .unwrap()
        .push(wire("data", "out", "part", "out"));
    let error = simulate(root, definitions, None).err().unwrap();
    assert!(error.contains("multiple drivers for part.out"), "{error}");
}

#[test]
fn bounds_expansion_of_repeated_placements_by_components_and_wires() {
    let mut wide = json!({"components": [], "wires": []});
    wide["components"] = json!((0..128)
        .map(|i| json!({"id": format!("in{i}"), "type": "INPUT"}))
        .collect::<Vec<_>>());
    let mut wired = json!({"components": [{"id": "a", "type": "INPUT"}], "wires": []});
    for i in 0..110 {
        let id = format!("g{i}");
        wired["components"]
            .as_array_mut()
            .unwrap()
            .push(json!({"id": id, "type": "AND"}));
        for pin in ["a", "b"] {
            wired["wires"]
                .as_array_mut()
                .unwrap()
                .push(wire("a", "out", &id, pin));
        }
    }
    for (leaf, count, limit) in [(wide, 8, "1,024 components"), (wired, 10, "2,048 wires")] {
        let root = json!({
            "components": (0..count).map(|i| placement(&format!("p{i}"), "leaf")).collect::<Vec<_>>(),
            "wires": []
        });
        let error = simulate(root, json!({"leaf": leaf}), None).err().unwrap();
        assert!(error.contains(limit), "{error}");
    }
}

#[test]
fn deeply_nested_placements_use_the_same_expansion_limit() {
    let root = json!({"components": [placement("p", "c1")], "wires": []});
    let mut definitions = serde_json::Map::new();
    for depth in 1..1023 {
        definitions.insert(
            format!("c{depth}"),
            json!({
                "components": [placement("p", &format!("c{}", depth + 1))], "wires": []
            }),
        );
    }
    definitions.insert(
        "c1023".into(),
        json!({"components": [{"id": "a", "type": "INPUT"}], "wires": []}),
    );
    assert!(simulate(root.clone(), Value::Object(definitions.clone()), None).is_ok());
    definitions.get_mut("c1023").unwrap()["components"]
        .as_array_mut()
        .unwrap()
        .push(json!({"id": "b", "type": "INPUT"}));
    let error = simulate(root, Value::Object(definitions), None)
        .err()
        .unwrap();
    assert!(error.contains("1,024 components"), "{error}");
}
