/// The dice are part of the town's state, so that a town can be played again as it was.
/// The same numbers as rust/reference/dice.ts.
#[derive(Clone, Debug)]
pub struct Dice(u32);
impl Dice {
    pub fn new(seed: u32) -> Self {
        Dice(seed)
    }
    pub fn roll(&mut self) -> f64 {
        self.0 = self.0.wrapping_add(0x6d2b79f5);
        let mut t = self.0;
        t = (t ^ (t >> 15)).wrapping_mul(t | 1);
        t ^= t.wrapping_add((t ^ (t >> 7)).wrapping_mul(t | 61));
        (t ^ (t >> 14)) as f64 / 4294967296.0
    }
}
