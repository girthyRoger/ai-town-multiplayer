//! The town's rules on plain data: no networking, no database and no clock of their own, so that whoever runs them (the
//! server, a test that plays a recording, one day a browser) brings the time, the dice and the saving.
pub mod commands;
pub mod dice;
pub mod engine;
pub mod events;
pub mod geo;
pub mod ground;
pub mod look;
pub mod map;
pub mod model;
pub mod mood;
pub mod needs;
pub mod perceive;
pub mod salience;
pub mod soil;
pub mod tables;
pub mod town;
pub mod walk;
