/* eslint-disable */
/**
 * Generated `api` utility.
 *
 * THIS CODE IS AUTOMATICALLY GENERATED.
 *
 * To regenerate, run `npx convex dev`.
 * @module
 */

import type * as agent_conversation from "../agent/conversation.js";
import type * as agent_embeddingsCache from "../agent/embeddingsCache.js";
import type * as agent_memory from "../agent/memory.js";
import type * as aiTown_agent from "../aiTown/agent.js";
import type * as aiTown_agentDescription from "../aiTown/agentDescription.js";
import type * as aiTown_agentInputs from "../aiTown/agentInputs.js";
import type * as aiTown_agentOperations from "../aiTown/agentOperations.js";
import type * as aiTown_clock from "../aiTown/clock.js";
import type * as aiTown_clockInputs from "../aiTown/clockInputs.js";
import type * as aiTown_commitment from "../aiTown/commitment.js";
import type * as aiTown_conversation from "../aiTown/conversation.js";
import type * as aiTown_conversationMembership from "../aiTown/conversationMembership.js";
import type * as aiTown_conversationState from "../aiTown/conversationState.js";
import type * as aiTown_areas from "../aiTown/areas.js";
import type * as aiTown_energy from "../aiTown/energy.js";
import type * as aiTown_eventLog from "../aiTown/eventLog.js";
import type * as aiTown_game from "../aiTown/game.js";
import type * as aiTown_group from "../aiTown/group.js";
import type * as aiTown_hunger from "../aiTown/hunger.js";
import type * as aiTown_ids from "../aiTown/ids.js";
import type * as aiTown_inputHandler from "../aiTown/inputHandler.js";
import type * as aiTown_inputs from "../aiTown/inputs.js";
import type * as aiTown_insertInput from "../aiTown/insertInput.js";
import type * as aiTown_location from "../aiTown/location.js";
import type * as aiTown_main from "../aiTown/main.js";
import type * as aiTown_mapRefresh from "../aiTown/mapRefresh.js";
import type * as aiTown_meeting from "../aiTown/meeting.js";
import type * as aiTown_movement from "../aiTown/movement.js";
import type * as aiTown_needs from "../aiTown/needs.js";
import type * as aiTown_perception from "../aiTown/perception.js";
import type * as aiTown_player from "../aiTown/player.js";
import type * as aiTown_playerDescription from "../aiTown/playerDescription.js";
import type * as aiTown_rest from "../aiTown/rest.js";
import type * as aiTown_routes from "../aiTown/routes.js";
import type * as aiTown_salience from "../aiTown/salience.js";
import type * as aiTown_social from "../aiTown/social.js";
import type * as aiTown_tileClasses from "../aiTown/tileClasses.js";
import type * as aiTown_vision from "../aiTown/vision.js";
import type * as aiTown_wake from "../aiTown/wake.js";
import type * as aiTown_world from "../aiTown/world.js";
import type * as aiTown_worldMap from "../aiTown/worldMap.js";
import type * as auth from "../auth.js";
import type * as constants from "../constants.js";
import type * as contract from "../contract.js";
import type * as crons from "../crons.js";
import type * as engine_abstractGame from "../engine/abstractGame.js";
import type * as engine_historicalObject from "../engine/historicalObject.js";
import type * as engine_queries from "../engine/queries.js";
import type * as http from "../http.js";
import type * as init from "../init.js";
import type * as map from "../map.js";
import type * as messages from "../messages.js";
import type * as music from "../music.js";
import type * as playerMemory_core from "../playerMemory/core.js";
import type * as playerMemory_store from "../playerMemory/store.js";
import type * as playtestReport from "../playtestReport.js";
import type * as signInPages from "../signInPages.js";
import type * as startAgain from "../startAgain.js";
import type * as testing from "../testing.js";
import type * as town from "../town.js";
import type * as util_FastIntegerCompression from "../util/FastIntegerCompression.js";
import type * as util_accessJwt from "../util/accessJwt.js";
import type * as util_assertNever from "../util/assertNever.js";
import type * as util_asyncMap from "../util/asyncMap.js";
import type * as util_compression from "../util/compression.js";
import type * as util_geometry from "../util/geometry.js";
import type * as util_isSimpleObject from "../util/isSimpleObject.js";
import type * as util_llm from "../util/llm.js";
import type * as util_minheap from "../util/minheap.js";
import type * as util_object from "../util/object.js";
import type * as util_playerToken from "../util/playerToken.js";
import type * as util_ranking from "../util/ranking.js";
import type * as util_signIn from "../util/signIn.js";
import type * as util_sleep from "../util/sleep.js";
import type * as util_types from "../util/types.js";
import type * as util_xxhash from "../util/xxhash.js";
import type * as world from "../world.js";

import type {
  ApiFromModules,
  FilterApi,
  FunctionReference,
} from "convex/server";

declare const fullApi: ApiFromModules<{
  "agent/conversation": typeof agent_conversation;
  "agent/embeddingsCache": typeof agent_embeddingsCache;
  "agent/memory": typeof agent_memory;
  "aiTown/agent": typeof aiTown_agent;
  "aiTown/agentDescription": typeof aiTown_agentDescription;
  "aiTown/agentInputs": typeof aiTown_agentInputs;
  "aiTown/agentOperations": typeof aiTown_agentOperations;
  "aiTown/clock": typeof aiTown_clock;
  "aiTown/clockInputs": typeof aiTown_clockInputs;
  "aiTown/commitment": typeof aiTown_commitment;
  "aiTown/conversation": typeof aiTown_conversation;
  "aiTown/conversationMembership": typeof aiTown_conversationMembership;
  "aiTown/conversationState": typeof aiTown_conversationState;
  "aiTown/areas": typeof aiTown_areas;
  "aiTown/energy": typeof aiTown_energy;
  "aiTown/eventLog": typeof aiTown_eventLog;
  "aiTown/game": typeof aiTown_game;
  "aiTown/group": typeof aiTown_group;
  "aiTown/hunger": typeof aiTown_hunger;
  "aiTown/ids": typeof aiTown_ids;
  "aiTown/inputHandler": typeof aiTown_inputHandler;
  "aiTown/inputs": typeof aiTown_inputs;
  "aiTown/insertInput": typeof aiTown_insertInput;
  "aiTown/location": typeof aiTown_location;
  "aiTown/main": typeof aiTown_main;
  "aiTown/mapRefresh": typeof aiTown_mapRefresh;
  "aiTown/meeting": typeof aiTown_meeting;
  "aiTown/movement": typeof aiTown_movement;
  "aiTown/needs": typeof aiTown_needs;
  "aiTown/perception": typeof aiTown_perception;
  "aiTown/player": typeof aiTown_player;
  "aiTown/playerDescription": typeof aiTown_playerDescription;
  "aiTown/rest": typeof aiTown_rest;
  "aiTown/routes": typeof aiTown_routes;
  "aiTown/salience": typeof aiTown_salience;
  "aiTown/social": typeof aiTown_social;
  "aiTown/tileClasses": typeof aiTown_tileClasses;
  "aiTown/vision": typeof aiTown_vision;
  "aiTown/wake": typeof aiTown_wake;
  "aiTown/world": typeof aiTown_world;
  "aiTown/worldMap": typeof aiTown_worldMap;
  auth: typeof auth;
  constants: typeof constants;
  contract: typeof contract;
  crons: typeof crons;
  "engine/abstractGame": typeof engine_abstractGame;
  "engine/historicalObject": typeof engine_historicalObject;
  "engine/queries": typeof engine_queries;
  http: typeof http;
  init: typeof init;
  map: typeof map;
  messages: typeof messages;
  music: typeof music;
  "playerMemory/core": typeof playerMemory_core;
  "playerMemory/store": typeof playerMemory_store;
  playtestReport: typeof playtestReport;
  signInPages: typeof signInPages;
  startAgain: typeof startAgain;
  testing: typeof testing;
  town: typeof town;
  "util/FastIntegerCompression": typeof util_FastIntegerCompression;
  "util/accessJwt": typeof util_accessJwt;
  "util/assertNever": typeof util_assertNever;
  "util/asyncMap": typeof util_asyncMap;
  "util/compression": typeof util_compression;
  "util/geometry": typeof util_geometry;
  "util/isSimpleObject": typeof util_isSimpleObject;
  "util/llm": typeof util_llm;
  "util/minheap": typeof util_minheap;
  "util/object": typeof util_object;
  "util/playerToken": typeof util_playerToken;
  "util/ranking": typeof util_ranking;
  "util/signIn": typeof util_signIn;
  "util/sleep": typeof util_sleep;
  "util/types": typeof util_types;
  "util/xxhash": typeof util_xxhash;
  world: typeof world;
}>;

/**
 * A utility for referencing Convex functions in your app's public API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = api.myModule.myFunction;
 * ```
 */
export declare const api: FilterApi<
  typeof fullApi,
  FunctionReference<any, "public">
>;

/**
 * A utility for referencing Convex functions in your app's internal API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = internal.myModule.myFunction;
 * ```
 */
export declare const internal: FilterApi<
  typeof fullApi,
  FunctionReference<any, "internal">
>;

export declare const components: {};
