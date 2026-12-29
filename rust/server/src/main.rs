//! The town over HTTP: one process keeps it in memory, answers its players from there, and saves it after every step.
//!   server <town.json> <saved.sqlite> [address]
//! It answers in the form the CLI already speaks: POST /api/query and /api/mutation, and the sync connection's
//! subscription to `news:latest`.
mod save;

use axum::extract::ws::{Message, WebSocket};
use axum::extract::{Path, State, WebSocketUpgrade};
use axum::response::Response;
use axum::routing::{any, get, post};
use axum::{Json, Router};
use rules::dice::Dice;
use rules::tables::TABLES;
use rules::town::Town;
use save::Saver;
use serde_json::{Value, json};
use sha2::{Digest, Sha256};
use std::sync::{Arc, Mutex, MutexGuard};
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};
use tokio::sync::watch;

const STEP: Duration = Duration::from_secs(1);

struct Served {
    town: Mutex<Town>,
    /// Goes up when anyone's news may have changed.
    changed: watch::Sender<u64>,
}
type App = Arc<Served>;

fn now() -> f64 {
    SystemTime::now().duration_since(UNIX_EPOCH).map_or(0.0, |d| d.as_millis() as f64)
}
impl Served {
    /// A command that panicked while it held the town may have left it half changed: then nothing goes on.
    fn town(&self) -> MutexGuard<'_, Town> {
        self.town.lock().unwrap_or_else(|_| std::process::abort())
    }
    fn news_changed(&self) {
        self.changed.send_modify(|n| *n += 1);
    }
}

/// Whose sign-in this is.
fn whose(town: &Town, args: &Value, now: f64) -> Option<String> {
    let token = args["token"].as_str().filter(|t| !t.is_empty() && t.len() <= 256)?;
    let hash: String = Sha256::digest(token).iter().map(|b| format!("{b:02x}")).collect();
    town.sessions.get(&hash).filter(|s| s.access_expires > now).map(|s| s.character_id.clone())
}
fn refused(why: impl Into<Value>) -> Value {
    json!({ "status": "error", "errorMessage": "Refused", "errorData": why.into(), "logLines": [] })
}
fn answer(app: &Served, path: &str, args: &Value) -> Value {
    let name = match path {
        "news:latest" => "news",
        _ => path.strip_prefix("town:").unwrap_or(""),
    };
    if name == "version" {
        return json!({ "status": "success", "value": { "server": { "version": env!("CARGO_PKG_VERSION") }, "contracts": [TABLES.contract], "signIn": null }, "logLines": [] });
    }
    let now = now();
    let mut town = app.town();
    let Some(me) = whose(&town, args, now) else {
        return if name == "news" { json!({ "status": "success", "value": null, "logLines": [] }) } else { refused("Not signed in. Sign in again: town login") };
    };
    let result = town.call(&me, name, args, now);
    drop(town);
    match result {
        Some(Ok(value)) => {
            if name == "listen" {
                app.news_changed();
            }
            json!({ "status": "success", "value": value, "logLines": [] })
        }
        Some(Err(why)) => refused(why),
        None => refused(format!("This server has no {path}")),
    }
}
async fn call(State(app): State<App>, Json(body): Json<Value>) -> Json<Value> {
    let args = if body["args"].is_array() { &body["args"][0] } else { &body["args"] };
    Json(answer(&app, body["path"].as_str().unwrap_or(""), args))
}
/// The CLI names the function in the address.
async fn run_named(State(app): State<App>, Path(name): Path<String>, Json(body): Json<Value>) -> Json<Value> {
    Json(answer(&app, &format!("town:{name}"), &body["args"]))
}

async fn sync(State(app): State<App>, upgrade: WebSocketUpgrade) -> Response {
    upgrade.on_upgrade(|socket| async move {
        // It ends when the other side goes.
        let _ = follow(app, socket).await;
    })
}
/// The part of the sync connection that `town watch` uses: one subscription to `news:latest`, and `news:keep`.
async fn follow(app: App, mut socket: WebSocket) -> Result<(), axum::Error> {
    let mut changed = app.changed.subscribe();
    let id = app.town().id.clone();
    let mut subscribed: Option<(Value, String)> = None;
    let mut told: Option<Value> = None;
    let mut quiet = tokio::time::interval(Duration::from_secs(15));
    loop {
        tokio::select! {
            said = socket.recv() => {
                let Some(said) = said else { return Ok(()) };
                let Message::Text(text) = said? else { continue };
                let said: Value = serde_json::from_str(&text).unwrap_or(Value::Null);
                match said["type"].as_str() {
                    Some("ModifyQuerySet") => {
                        let query = &said["modifications"][0];
                        let who = (query["udfPath"] == "news:latest").then(|| whose(&app.town(), &query["args"][0], now())).flatten();
                        subscribed = who.map(|who| (query["queryId"].clone(), who));
                        told = None;
                    }
                    Some("Mutation") if said["udfPath"] == "news:keep" => {
                        keep(&app, &said["args"][0]);
                        let done = json!({ "type": "MutationResponse", "requestId": said["requestId"], "success": true, "result": null, "logLines": [] });
                        socket.send(Message::Text(done.to_string().into())).await?;
                    }
                    _ => {}
                }
            }
            // The town is never dropped while it is served.
            _ = changed.changed() => {}
            _ = quiet.tick() => socket.send(Message::Text(r#"{"type":"Ping"}"#.into())).await?,
        }
        let Some((query, who)) = &subscribed else { continue };
        let latest = app.town().news.of.get(who).map_or(Value::Null, |n| n.latest(&id));
        if told.as_ref() != Some(&latest) {
            let update = json!({ "type": "Transition", "modifications": [{ "type": "QueryUpdated", "queryId": query, "value": latest, "logLines": [], "journal": null }] });
            socket.send(Message::Text(update.to_string().into())).await?;
            told = Some(latest);
        }
    }
}

fn keep(app: &Served, args: &Value) {
    let now = now();
    let mut town = app.town();
    if let Some(who) = whose(&town, args, now) {
        town.keep(&who, args["listener"].as_str().unwrap_or(""), now);
    }
}

/// The engine: a step each second, then what it changed is saved, off the lock.
fn run(app: &Served, saver: &mut Saver) {
    let mut next = Instant::now() + STEP;
    let (mut steps, mut stepping, mut longest, mut saving) = (0u32, Duration::ZERO, Duration::ZERO, Duration::ZERO);
    loop {
        std::thread::sleep(next.saturating_duration_since(Instant::now()));
        let start = Instant::now();
        let mut town = app.town();
        town.step(now());
        let changed = saver.changed(&town);
        drop(town);
        let took = start.elapsed();
        app.news_changed();
        let start = Instant::now();
        if let Err(e) = saver.save(changed) {
            // The next save holds all that this one would have.
            eprintln!("The town could not be saved: {e}");
        }
        (steps, stepping, longest, saving) = (steps + 1, stepping + took, longest.max(took), saving + start.elapsed());
        if steps == 30 {
            println!("30 steps: {:.2} ms each, {:.2} at most; saving {:.2} ms each", stepping.as_secs_f64() * 1e3 / 30.0, longest.as_secs_f64() * 1e3, saving.as_secs_f64() * 1e3 / 30.0);
            (steps, stepping, longest, saving) = (0, Duration::ZERO, Duration::ZERO, Duration::ZERO);
        }
        next = (next + STEP).max(Instant::now());
    }
}

#[tokio::main]
async fn main() -> Result<(), Box<dyn std::error::Error>> {
    let args: Vec<String> = std::env::args().collect();
    let [_, from, saved, rest @ ..] = &args[..] else { return Err("server <town.json> <saved.sqlite> [address]".into()) };
    let seed = now() as u32;
    let mut town = Town::load(&std::fs::read_to_string(from)?, now(), Dice::new(seed))?;
    let mut saver = Saver::open(saved)?;
    if saver.load(&mut town, now(), Dice::new(seed))? {
        println!("The town goes on from where it was saved");
    }
    let app: App = Arc::new(Served { town: Mutex::new(town), changed: watch::channel(0).0 });
    let engine = app.clone();
    std::thread::spawn(move || {
        // Without its engine the town would stand still and still answer.
        let _stop = AbortOnPanic;
        run(&engine, &mut saver);
    });
    let routes = Router::new()
        .route("/version", get(|| async { "rust-slice" }))
        .route("/api/query", post(call))
        .route("/api/mutation", post(call))
        .route("/api/run/town/{name}", post(run_named))
        .route("/api/{version}/sync", any(sync))
        .with_state(app);
    let listener = tokio::net::TcpListener::bind(rest.first().map_or("127.0.0.1:3330", |a| a)).await?;
    axum::serve(listener, routes).await?;
    Ok(())
}
struct AbortOnPanic;
impl Drop for AbortOnPanic {
    fn drop(&mut self) {
        std::process::abort();
    }
}
