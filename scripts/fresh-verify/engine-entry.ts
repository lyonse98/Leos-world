// Bundle entry for the fresh-shell verification harness.
// Bundled with esbuild (platform=node) by run.mjs; never shipped.
export { Tour } from '../../src/core/tour';
export { collectLibraryIndexPages, LIBRARY_INDEX_PAGE_SIZE, isAudioPath, isAudioStateRow } from '../../src/core/backend';
export { WELCOME_REACH_CEILING_M, OPENING_WELCOME_GUARD_MS, JUNCTION_KEY_SHAPE, isJunctionKey, FILLER_CAP_S, fillerSoundedSec, shelfNeighborhoodNear, parentShelfNeighborhoodNear } from '../../src/core/tour';
export * as microHello from '../../src/core/microHello';
export { Player, makePrimeUrl } from '../../src/core/player';
export {
  discoverCandidates,
  searchNearbyWithKeyWalk,
  applyHouseDemotion,
  applyPartnerBoost,
  applyProfileBoost,
  applyDateBoost,
  candidateTopics,
  STORY_TYPES,
  SEAT_NEAR_TYPES,
  HOUSE_SCORE_PENALTY,
  HOUSE_SCORE_PENALTY_SOLID,
  HOUSE_SCORE_PENALTY_DEAD,
} from '../../src/core/facts';
export * as profileRank from '../../src/core/profileRank';
export * as onThisDay from '../../src/core/onThisDay';
export { dateFor, datesFor, STORY_DATES, DAY_BANK, dayBankOn } from '../../src/data/storyDates';
export { isTier1HouseException } from '../../src/data/tier1HouseExceptions';
export { composeRoutePlan } from '../../src/core/routeMode';
export * as tellingTags from '../../src/core/tellingTags';
export { storyShapeFor, STORY_SHAPE } from '../../src/data/storyShape';
export * as routeMode from '../../src/core/routeMode';
export * as partners from '../../src/data/partners';
export * as freshness from '../../src/core/freshness';
export * as currentEvents from '../../src/core/currentEvents';
export * as eventsFeed from '../../src/core/eventsFeed';
export { EVENT_FEEDS } from '../../src/data/eventFeeds';
export * as suggestions from '../../src/core/suggestions';
export * as proposals from '../../src/core/proposals';
export * as placeMemory from '../../src/core/placeMemory';
export * as liveSpend from '../../src/core/liveSpend';
export * as duo from '../../src/core/duo';
export * as duoPersona from '../../src/services/duoPersona';
export * as audioFinish from '../../src/core/audioFinish';
export { hashString } from '../../src/utils/hash';
export { houseImportanceFor } from '../../src/data/houseImportance';
export {
  daypartOf,
  eligibleIntroForms,
  fallbackIntroForm,
  validateHookText,
} from '../../src/core/introForms';
export { routeInterItemGapMs } from '../../src/core/routePlayback';
export { CORRIDOR_SEGMENTS, CORRIDOR_BUFFER_M, matchCorridor, matchCorridorCandidates, corridorForwardBearingDeg, headingDeltaDeg } from '../../src/data/corridors';
export { resolveFillerRegion } from '../../src/data/fillerRegions';
export { geoFenceVerdict, rowFencedByGeoFence, SAN_DIEGO_CITIES } from '../../src/core/geoFence';
export * as taleLockout from '../../src/core/taleLockout';
export * as lookup from '../../src/core/lookup';
export * as lookupQaLog from '../../src/core/lookupQaLog';
export * as placesHours from '../../src/core/placesHours';
export * as lookupHistory from '../../src/core/lookupHistory';
export * as shareCard from '../../src/core/shareCard';
export * as deviceHeading from '../../src/core/deviceHeading';
export { regionForStory, STORY_REGIONS, HOME_REGION } from '../../src/data/storyRegions';
export { COMMENTARY_CLIPS, isSdFlavoredClip } from '../../src/content/commentary';
export { isTesterUnlocked, tryTesterUnlock, TESTER_ACCESS_CODE } from '../../src/core/accessGate';
export * as profile from '../../src/core/profile';
export * as riderPresets from '../../src/core/riderPresets';
export * as routeManifest from '../../src/core/routeManifest';
export * as historyReset from '../../src/core/historyReset';
export { ProfileEditor, formFromProfile, saveDeclaredForm } from '../../src/profileUi';
export {
  AmbientBedController,
  resolveAmbientBed,
  isUrbanAreaName,
  AMBIENT_FULL_LEVEL,
  AMBIENT_DUCK_LEVEL,
} from '../../src/core/ambience';

export * as imagability from '../../src/core/imagability';
export * as housePortal from '../../src/core/housePortal';
export * as savedRoutes from '../../src/core/savedRoutes';
export * as routeEpisode from '../../src/core/routeEpisode';
export * as gemini from '../../src/core/gemini';
