//! Mood (aiTown/mood.ts, foodWear.ts): the feelings held, what they add up to, and what a character is used to.
use crate::geo::round;
use crate::needs::{Meter, DAY_MS};
use crate::tables::{feeling, TABLES};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};

const WORDS: [&str; 5] = ["miserable", "low", "neutral", "content", "happy"];
const NEUTRAL: i32 = 2;
const FIRST_AT: f64 = 15.0;
const FIRST_OVER_AT: f64 = 8.0;
const SECOND_AT: f64 = 35.0;
const SECOND_OVER_AT: f64 = 28.0;
const RISES_FULLY_AT: f64 = 20.0;

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct Who {
    pub key: String,
    pub name: String,
}
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct Feeling {
    pub kind: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub left: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub share: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub who: Option<Who>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub with: Option<Vec<String>>,
}
impl Feeling {
    pub fn key(&self) -> String {
        match &self.who {
            Some(w) => format!("{}:{}", self.kind, w.key),
            None => self.kind.clone(),
        }
    }
    fn strength(&self) -> f64 {
        feeling(&self.kind).strength * self.share.unwrap_or(1.0)
    }
}
#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct FoodWear {
    pub food: String,
    pub level: f64,
    pub left: f64,
}
#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Mood {
    pub feelings: Vec<Feeling>,
    pub level: i32,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub food_wear: Option<Vec<FoodWear>>,
    pub height: f64,
    pub standard: f64,
    pub used: usize,
}
fn easing(per_day: f64, dt: f64) -> f64 {
    1.0 - (1.0 - per_day).powf(dt / DAY_MS)
}
fn counting(feelings: &[Feeling]) -> Vec<&Feeling> {
    let treat = |f: &&Feeling| feeling(&f.kind).treat;
    let mut treats: Vec<&Feeling> = feelings.iter().filter(treat).collect();
    treats.sort_by(|a, b| b.strength().total_cmp(&a.strength()).then(b.left.unwrap_or(0.0).total_cmp(&a.left.unwrap_or(0.0))));
    let best = treats.first().copied();
    feelings.iter().filter(|f| !treat(f) || best.is_some_and(|b| std::ptr::eq(b, *f))).collect()
}
pub fn strength_of(feelings: &[Feeling]) -> f64 {
    round(counting(feelings).iter().map(|f| f.strength()).sum::<f64>() * 1e6) / 1e6
}
fn level_of(value: f64) -> i32 {
    let steps = if value.abs() >= SECOND_AT { 2 } else if value.abs() >= FIRST_AT { 1 } else { 0 };
    NEUTRAL + if value < 0.0 { -steps } else { steps }
}
fn next_level(level: i32, value: f64) -> i32 {
    let next = level_of(value);
    if level == 0 && next > 0 && value < -SECOND_OVER_AT {
        return 0;
    }
    if level <= 1 && next == NEUTRAL && value < -FIRST_OVER_AT {
        return 1;
    }
    if level == 4 && next < 4 && value > SECOND_OVER_AT {
        return 4;
    }
    if level >= 3 && next == NEUTRAL && value > FIRST_OVER_AT {
        return 3;
    }
    next
}
pub fn fell(was: &str, state: &str) -> bool {
    let at = |w: &str| WORDS.iter().position(|x| *x == w);
    at(state) < at(was)
}
pub fn mood_text(state: &str) -> String {
    format!("You feel {state}.")
}

struct UsedTo {
    word: &'static str,
    from: f64,
    now: &'static str,
    got: &'static str,
}
const USED_TO: [UsedTo; 4] = [
    UsedTo { word: "little", from: f64::NEG_INFINITY, now: "used to little: small comforts go a long way.", got: "" },
    UsedTo { word: "simple", from: 5.0, now: "used to a simple life.", got: "a simple life" },
    UsedTo { word: "good", from: 15.0, now: "used to a good life: it takes more to please you.", got: "a good life" },
    UsedTo { word: "fine", from: 27.0, now: "used to a fine life: it takes a lot to please you.", got: "a fine life" },
];
pub fn got_used_to_text(word: &str, was: &str) -> String {
    let at = |w: &str| USED_TO.iter().position(|r| r.word == w).unwrap_or(0);
    let (now, before) = (at(word), at(was));
    format!("You have got used to {}.", if now > before { USED_TO[now].got } else { "a simpler life" })
}

impl Mood {
    pub fn word(&self) -> &'static str {
        WORDS.get(self.level as usize).copied().unwrap_or("neutral")
    }
    pub fn value(&self) -> f64 {
        strength_of(&self.feelings)
    }
    fn zero(&self) -> f64 {
        self.standard * 0.5
    }
    fn living(&self) -> f64 {
        let of: Vec<Feeling> = self.feelings.iter().filter(|f| feeling(&f.kind).living).cloned().collect();
        strength_of(&of).max(0.0)
    }
    /// Game time passes.
    pub fn age(&mut self, dt: f64) {
        self.height += (self.value() - self.zero() - self.height) * easing(0.5, dt);
        let gap = self.living() - self.standard;
        let content = if self.level > NEUTRAL { ((self.height - FIRST_OVER_AT) / (RISES_FULLY_AT - FIRST_OVER_AT)).clamp(0.0, 1.0) } else { 0.0 };
        if gap > 0.0 {
            self.standard += gap * easing(0.15, dt) * content;
        } else {
            self.standard += gap * easing(if self.level < NEUTRAL { 0.12 } else { 0.07 }, dt);
        }
        if let Some(worn) = &mut self.food_wear {
            for w in worn.iter_mut() {
                let steps = if dt < w.left { 0.0 } else { 1.0 + ((dt - w.left) / DAY_MS).floor() };
                w.level = (w.level - steps).clamp(0.0, 3.0);
                w.left = w.left - dt + steps * DAY_MS;
            }
            worn.retain(|w| w.level > 0.0);
            if worn.is_empty() {
                self.food_wear = None;
            }
        }
        for f in &mut self.feelings {
            f.left = f.left.map(|l| l - dt);
        }
        self.feelings.retain(|f| f.left.is_none_or(|l| l > 0.0));
    }
    /// Starts and ends the feelings held under a condition, as the needs are now.
    pub fn hold(&mut self, hunger: Option<&Meter>, social: Option<&Meter>) {
        for def in &TABLES.feelings {
            let Some(condition) = &def.held_while else { continue };
            let holds = match condition.as_str() {
                "starving" => hunger.is_some_and(|m| m.level() == 2),
                "lonely" => social.is_some_and(|m| m.level() == 1),
                _ => social.is_some_and(|m| m.level() == 2),
            };
            let held = self.feelings.iter().any(|f| f.kind == def.kind);
            if holds && !held {
                self.feelings.push(Feeling { kind: def.kind.clone(), left: None, share: None, who: None, with: None });
            } else if !holds && held {
                self.feelings.retain(|f| f.kind != def.kind);
            }
        }
    }
    /// The word it was, if it changed.
    pub fn settle_word(&mut self) -> Option<&'static str> {
        let was = self.word();
        self.level = next_level(self.level, self.height);
        (self.word() != was).then_some(was)
    }
    pub fn used_to(&self) -> &'static str {
        USED_TO[self.used.min(3)].word
    }
    pub fn settle_used(&mut self) -> Option<&'static str> {
        let (was, zero) = (self.used_to(), self.zero());
        while self.used + 1 < USED_TO.len() && zero >= USED_TO[self.used + 1].from {
            self.used += 1;
        }
        while self.used > 0 && zero < USED_TO[self.used].from - 2.0 {
            self.used -= 1;
        }
        (self.used_to() != was).then_some(was)
    }
    /// The feelings that count, as the player reads them: those that lower first, each side strongest first.
    pub fn view(&self) -> Vec<Value> {
        let order = |f: &Feeling| TABLES.feelings.iter().position(|d| d.kind == f.kind);
        let mut held = counting(&self.feelings);
        held.sort_by(|a, b| b.strength().abs().total_cmp(&a.strength().abs()).then(order(a).cmp(&order(b))));
        let (down, up): (Vec<_>, Vec<_>) = held.into_iter().partition(|f| feeling(&f.kind).strength < 0.0);
        down.into_iter().chain(up).map(feeling_view).collect()
    }
    pub fn used_view(&self) -> Value {
        let row = &USED_TO[self.used.min(3)];
        json!({ "state": row.word, "text": format!("You are {}", row.now) })
    }
}
fn effect_text(kind: &str, share: f64) -> String {
    let strength = feeling(kind).strength;
    let size = (strength * share).abs();
    let much = if size >= 25.0 { "a lot" } else if size >= 10.0 { "somewhat" } else { "a little" };
    format!("{} your mood {much}", if strength < 0.0 { "lowers" } else { "lifts" })
}
fn about(text: &str, who: Option<&str>, with: Option<&Vec<String>>) -> String {
    let shared = with.filter(|w| !w.is_empty()).map_or_else(|| "someone".to_string(), |w| crate::geo::list_names(w));
    text.replacen("{who}", who.unwrap_or("someone"), 1).replacen("{with}", &shared, 1)
}
pub fn capital(text: &str) -> String {
    let mut c = text.chars();
    c.next().map_or(String::new(), |f| f.to_uppercase().collect::<String>() + c.as_str())
}
fn feeling_view(f: &Feeling) -> Value {
    let def = feeling(&f.kind);
    let effect = effect_text(&f.kind, f.share.unwrap_or(1.0));
    let lasts = match (&def.held_while, def.lasts_ms) {
        (Some(w), _) => format!("while you are {w}"),
        (_, Some(ms)) if ms >= DAY_MS / 2.0 => "for about a day".into(),
        _ => "for a few hours".into(),
    };
    let cause = about(&def.cause, f.who.as_ref().map(|w| w.name.as_str()), f.with.as_ref());
    json!({ "id": f.kind, "cause": cause, "effect": effect, "lasts": lasts, "text": format!("{}: {effect}, {lasts}.", capital(&cause)) })
}
/// "You ate a bread: it lifts your mood somewhat."
pub fn feeling_text(kind: &str, who: Option<&str>, with: Option<&Vec<String>>, share: Option<f64>) -> String {
    format!("{}: it {}.", about(&feeling(kind).starts, who, with), effect_text(kind, share.unwrap_or(1.0)))
}
pub fn lowers(kind: &str) -> bool {
    TABLES.feelings.iter().any(|f| f.kind == kind && f.strength < 0.0)
}
