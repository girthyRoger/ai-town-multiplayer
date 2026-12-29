//! Plays a recording of the TypeScript rules (rust/reference/record.ts) through these, from the same town, and tells
//! every answer that differs:  replay <town.json> <recording.jsonl>... [--only fn] [--show n]
use rules::dice::Dice;
use rules::town::Town;
use serde_json::Value;
use std::collections::BTreeMap;

/// The paths at which two answers differ. Numbers are the same within rounding.
fn differ(ours: &Value, theirs: &Value, at: &str, out: &mut Vec<(String, String)>) {
    match (ours, theirs) {
        (Value::Number(a), Value::Number(b)) => {
            let (a, b) = (a.as_f64().unwrap_or(f64::NAN), b.as_f64().unwrap_or(f64::NAN));
            if (a - b).abs() > 1e-9 * a.abs().max(b.abs()).max(1.0) {
                out.push((at.into(), format!("{a} for {b}")));
            }
        }
        (Value::Object(a), Value::Object(b)) => {
            for (k, v) in a {
                match b.get(k) {
                    Some(w) => differ(v, w, &format!("{at}.{k}"), out),
                    None => out.push((format!("{at}.{k}"), format!("{v} for nothing"))),
                }
            }
            for (k, w) in b.iter().filter(|(k, _)| !a.contains_key(*k)) {
                out.push((format!("{at}.{k}"), format!("nothing for {w}")));
            }
        }
        (Value::Array(a), Value::Array(b)) if a.len() == b.len() => a.iter().zip(b).for_each(|(v, w)| differ(v, w, &format!("{at}[]"), out)),
        (a, b) if a == b => {}
        (a, b) => out.push((at.into(), format!("{a} for {b}"))),
    }
}

fn main() {
    let mut args: Vec<String> = std::env::args().skip(1).collect();
    let mut option = |name: &str| {
        let i = args.iter().position(|a| a == name)?;
        args.remove(i);
        Some(args.remove(i))
    };
    let only = option("--only");
    let show: usize = option("--show").and_then(|s| s.parse().ok()).unwrap_or(2);
    let town = std::fs::read_to_string(&args[0]).expect("a town");
    let mut failed = false;
    for file in &args[1..] {
        let lines = std::fs::read_to_string(file).expect("a recording");
        let lines: Vec<Value> = lines.lines().map(|l| serde_json::from_str(l).expect("a line of JSON")).collect();
        let mut town = Town::load(&town, lines[0]["at"].as_f64().expect("a time"), Dice::new(7)).expect("a town that loads");
        let mut counts: BTreeMap<String, (usize, usize)> = BTreeMap::new();
        let mut kinds: BTreeMap<String, (usize, Vec<String>)> = BTreeMap::new();
        let mut spent: BTreeMap<String, std::time::Duration> = BTreeMap::new();
        for line in &lines[1..] {
            let (at, name) = (line["at"].as_f64().expect("a time"), line["fn"].as_str().expect("a name"));
            let start = std::time::Instant::now();
            let (ours, theirs) = if name == "step" {
                town.step(at);
                *spent.entry(name.into()).or_default() += start.elapsed();
                (serde_json::to_value(&town.saved.world).expect("JSON"), &line["world"])
            } else {
                let answer = town.call(line["who"].as_str().unwrap_or(""), name, &line["args"], at).expect("a command of the slice");
                *spent.entry(name.into()).or_default() += start.elapsed();
                match answer {
                    Ok(v) => (v, line.get("ok").unwrap_or(&line["error"])),
                    Err(e) => (Value::String(e), line.get("error").unwrap_or(&Value::Null)),
                }
            };
            let mut found = vec![];
            differ(&ours, theirs, name, &mut found);
            let count = counts.entry(name.into()).or_default();
            count.0 += 1;
            count.1 += usize::from(!found.is_empty());
            if only.as_ref().is_some_and(|o| o != name) {
                continue;
            }
            for (path, what) in found {
                let kind = kinds.entry(path).or_default();
                kind.0 += 1;
                if kind.1.len() < show {
                    kind.1.push(format!("at {at} {}: {}", line["who"].as_str().unwrap_or(""), what.chars().take(300).collect::<String>()));
                }
            }
        }
        println!("{file}: {:.0} ms of our time", spent.values().sum::<std::time::Duration>().as_secs_f64() * 1000.0);
        for (name, (all, bad)) in counts {
            failed |= bad > 0;
            println!("  {name}: {all} compared, {bad} differ, {:.3} ms each", spent[&name].as_secs_f64() * 1000.0 / all as f64);
        }
        for (path, (n, examples)) in kinds {
            println!("  {path}: {n}");
            examples.iter().for_each(|e| println!("      {e}"));
        }
    }
    std::process::exit(failed.into());
}
