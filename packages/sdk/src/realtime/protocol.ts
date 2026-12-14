import { z } from 'zod';
import type {
  AvatarData,
  CharacterConfigs,
  EmoteId,
  PingIntent,
  MicState,
  PlayerId,
  PlayerPose,
  HeldItem,
  PresenceStatus,
  Stroke,
  Vec3,
  WorldMap,
  WorldObjects,
  ZombieState,
} from '../game-state/types.ts';
import { ZDeskClaimant, type DeskClaimant } from './desk-claim.ts';
import { ZWorldConstants, type WorldConstants } from '../game-state/world-constants.ts';
import { ZPlacedProp, type PlacedProp } from '../placement/props.ts';
import { SPELL_IDS, SPELL_RANGE_M, type SpellId } from '../spells/index.ts';
import { EMOTE_IDS, HELD_ITEMS, PING_INTENTS, PLAYER_POSES, STATUS_EMOJI_MAX, STATUS_TEXT_MAX, isStatusEmoji } from '../game-state/types.ts';
import type { SerializedOfficeState } from '../game-state/snapshot.ts';
import { CHAT_MAX_LENGTH } from '../social/chat.ts';

// --- Envelope ---

export type Envelope = {
  kind: string;
  v: number;
  actorId: PlayerId;
  seq: number;
  t: number;
};

const ZVec3 = z.object({ x: z.number(), y: z.number(), z: z.number() });

const ZAvatarData: z.ZodType<AvatarData> = z.object({
  model: z.string(),
  viewMode: z.enum(['3d', '2d']).optional(),
  colors: z.record(z.string(), z.string()).optional(),
  accessories: z.array(z.string()).optional(),
});

const ZStroke: z.ZodType<Stroke> = z.object({
  id: z.string(),
  authorId: z.string(),
  points: z.array(z.object({ x: z.number(), y: z.number() })),
  color: z.string(),
  width: z.number(),
  t: z.number(),
});

const ZZombieEntity = z.object({
  id: z.string(),
  pos: ZVec3,
  hp: z.number(),
  target: z.string().nullable(),
});

const ZZombieState: z.ZodType<ZombieState> = z.object({
  phase: z.enum(['idle', 'wave', 'between']),
  wave: z.number(),
  totalKills: z.number(),
  hostId: z.string().nullable(),
  entities: z.record(z.string(), ZZombieEntity),
  playerHealths: z.record(z.string(), z.number()),
});

const ZPresenceStatus = z.enum(['available', 'away']);
const ZMicState = z.enum(['none', 'muted', 'silent', 'speaking']);

const ZPlayerState = z.object({
  id: z.string(),
  name: z.string(),
  pos: ZVec3,
  vel: ZVec3,
  yaw: z.number(),
  hp: z.number(),
  isDead: z.boolean(),
  isAirborne: z.boolean(),
  avatar: ZAvatarData,
  jitsiRoom: z.string().nullable(),
  jitsiParticipantId: z.string().nullable().optional(),
  status: ZPresenceStatus,
  mic: ZMicState,
  seat: z.string().nullable().optional(),
  pose: z.enum(PLAYER_POSES).nullable().optional(),
  poseRack: z.string().nullable().optional(),
  held: z.enum(HELD_ITEMS).nullable().optional(),
  heldStand: z.string().nullable().optional(),
  statusText: z.string().nullable().optional(),
  statusEmoji: z.string().nullable().optional(),
  focus: z.boolean().optional(),
  handRaised: z.boolean().optional(),
});

const ZChatMessageObj = z.object({
  id: z.string(),
  authorId: z.string(),
  text: z.string(),
  t: z.number(),
});

const ZInventoryItem = z.object({
  id: z.string(),
  itemId: z.string(),
  qty: z.number(),
  acquiredAt: z.number(),
});

const ZWhiteboardState = z.object({
  strokes: z.array(ZStroke),
  cleared: z.number(),
});

const ZRealtimeState = z.object({
  status: z.enum(['connecting', 'live', 'reconnecting', 'replaced', 'snapshot-pending']),
  snapshotTarget: z.string().nullable(),
  versionWarnings: z.record(z.string(), z.number()),
});

const ZScreenShareSignal = z.object({
  ownerId: z.string(),
  stream: z.null(),
  signalState: z.enum(['idle', 'offering', 'answering', 'connected', 'error']),
});

const ZRuntime = z.object({
  tickRate: z.number(),
  lastTick: z.number(),
  protocolVersion: z.number(),
});

const ZCubeAppearance = z.object({
  color: z.string().optional(),
  modelUrl: z.string().optional(),
});
const ZCubeKind = z.object({
  id: z.string(),
  walkable: z.boolean(),
  appearance: ZCubeAppearance.optional(),
});
const ZWorldMap: z.ZodType<WorldMap> = z.object({
  gridSize: z.number().int().positive(),
  cubeSize: z.number().positive(),
  origin: z.object({ x: z.number(), z: z.number() }),
  layers: z.array(
    z.object({
      kind: z.string(),
      cells: z.array(z.object({ i: z.number().int(), j: z.number().int() })),
    }),
  ),
  kinds: z.record(z.string(), ZCubeKind),
});

const ZCharacterConfig = z.object({
  speedMultiplier: z.number().optional(),
  runSpeedMultiplier: z.number().optional(),
  turnSpeed: z.number().optional(),
  charRadius: z.number().optional(),
  bumpEasingMs: z.number().optional(),
  walkAnimSpeed: z.number().optional(),
  runAnimSpeed: z.number().optional(),
  idleAnimSpeed: z.number().optional(),
});

const ZCharacterConfigs: z.ZodType<CharacterConfigs> = z.record(
  z.string(),
  ZCharacterConfig,
);

const ZObjectInstance = z.object({
  id: z.string(),
  sourceCommandId: z.string(),
  kindId: z.string(),
  position: z.tuple([z.number(), z.number(), z.number()]),
  yawDeg: z.number().optional(),
});

const ZWorldObjects: z.ZodType<WorldObjects> = z.object({
  cubeSize: z.number().positive(),
  instances: z.array(ZObjectInstance),
});

/**
 * Real shape validation for snapshot:offer.state. Closes the trust-boundary
 * hole previously left by `z.any()` — a malformed snapshot can no longer
 * write garbage into local state via applySnapshot.
 */
const ZSerializedOfficeState: z.ZodType<SerializedOfficeState> = z.object({
  selfId: z.string(),
  officeId: z.string(),
  players: z.record(z.string(), ZPlayerState),
  proximity: z.record(z.string(), z.array(z.string())),
  chat: z.array(ZChatMessageObj),
  whiteboard: ZWhiteboardState,
  zombies: ZZombieState,
  inventory: z.array(ZInventoryItem),
  screenShares: z.record(z.string(), ZScreenShareSignal),
  realtime: ZRealtimeState,
  runtime: ZRuntime,
  worldMap: ZWorldMap,
  characterConfigs: ZCharacterConfigs,
  worldObjects: ZWorldObjects,
});

// --- Per-kind payload schemas (without envelope) ---

const ZPresencePosition = z.object({ pos: ZVec3, vel: ZVec3, yaw: z.number(), isAirborne: z.boolean() });
const ZPresenceStatusPayload = z.object({
  status: ZPresenceStatus,
  mic: ZMicState,
  jitsiRoom: z.string().nullable().optional(),
  jitsiParticipantId: z.string().nullable().optional(),
  idleMs: z.number().nonnegative().optional(),
  statusText: z.string().max(STATUS_TEXT_MAX).nullable().optional(),
  statusEmoji: z.string().max(STATUS_EMOJI_MAX).refine(isStatusEmoji).nullable().optional(),
  focus: z.boolean().optional(),
});
const ZPresenceSeat = z.object({ instanceId: z.string().nullable() });
const ZPresencePose = z.object({ pose: z.enum(PLAYER_POSES).nullable(), rack: z.string().nullable().optional() });
const ZPresenceHeld = z.object({ held: z.enum(HELD_ITEMS).nullable(), stand: z.string().nullable().optional() });
const ZSpellCast = z.object({
  spell: z.enum(SPELL_IDS),
  origin: ZVec3,
  dir: ZVec3,
  distance: z.number().min(0).max(SPELL_RANGE_M),
  targetId: z.string().min(1).nullable(),
});
const ZSpellEffectPayload = z.object({
  targetId: z.string().min(1),
  spell: z.enum(SPELL_IDS),
  casterId: z.string().min(1),
  remainingMs: z.number().positive(),
  elapsedMs: z.number(),
});
const ZOfficePropsPayload = z.object({ props: z.array(ZPlacedProp) });
const ZPresenceHand = z.object({ raised: z.boolean() });
const ZEmoteSend = z.object({ emote: z.enum(EMOTE_IDS) });
const ZPokeSend = z.object({ targetId: z.string().min(1).nullable() });
const ZDeskClaimsPayload = z.object({
  claims: z.record(z.string(), z.string()),
  claimants: z.record(z.string(), ZDeskClaimant).optional(),
});
const ZAvatarUpdate = z.object({ avatar: ZAvatarData, name: z.string().min(1) });
const ZChatMessage = z.object({ text: z.string() });
const ZChatNearby = z.object({ text: z.string().min(1).max(CHAT_MAX_LENGTH) });
const ZChatDirect = z.object({ targetId: z.string().min(1), text: z.string().min(1).max(CHAT_MAX_LENGTH) });
const ZWhiteboardStroke = z.object({ stroke: ZStroke });
const ZShotHit = z.object({ targetId: z.string(), dmg: z.number() });
const ZPingSend = z.object({ targetId: z.string().min(1), intent: z.enum(PING_INTENTS).optional() });
const ZZombieStatePayload = z.object({ state: ZZombieState });
const ZSnapshotRequest = z.object({});
const ZWorldConstantsPayload = z.object({ constants: ZWorldConstants });
const ZWorldMapPayload = z.object({ map: ZWorldMap });
const ZWorldCharactersPayload = z.object({ configs: ZCharacterConfigs });
const ZWorldObjectsPayload = z.object({ objects: ZWorldObjects });
const ZSnapshotOffer = z.object({
  target: z.string(),
  state: ZSerializedOfficeState,
  seqTable: z.record(z.string(), z.number()),
});

// --- NetEvent tagged union ---
//
// Only kinds with a real consumer in the engine are listed here. The spec
// (refactor-plan/03) lists more (whiteboard:clear/undo, screen:*, bubble:*,
// net:*, loot:open). They will be re-added as the corresponding subsystems
// are wired; until then keeping them out of the protocol prevents peers
// from sending events the receiver silently drops.

type SpellCastPayload = { spell: SpellId; origin: Vec3; dir: Vec3; distance: number; targetId: PlayerId | null };

type WithEnvelope<K extends string, V extends number, P = {}> = Envelope & { kind: K; v: V } & P;

export type NetEvent =
  | WithEnvelope<'presence:position', 1, { pos: Vec3; vel: Vec3; yaw: number; isAirborne: boolean }>
  | WithEnvelope<'presence:status', 1, {
      status: PresenceStatus;
      mic: MicState;
      jitsiRoom?: string | null;
      jitsiParticipantId?: string | null;
      idleMs?: number;
      statusText?: string | null;
      statusEmoji?: string | null;
      focus?: boolean;
    }
  >
  | WithEnvelope<'presence:seat', 1, { instanceId: string | null }>
  | WithEnvelope<'presence:pose', 1, { pose: PlayerPose | null; rack?: string | null }>
  | WithEnvelope<'presence:held', 1, { held: HeldItem | null; stand?: string | null }>
  | WithEnvelope<'spell:cast', 1, SpellCastPayload>
  | WithEnvelope<'spell:effect', 1, { targetId: PlayerId; spell: SpellId; casterId: PlayerId; remainingMs: number; elapsedMs: number }>
  | WithEnvelope<'office:props', 1, { props: PlacedProp[] }>
  | WithEnvelope<'presence:hand', 1, { raised: boolean }>
  | WithEnvelope<'emote:send', 1, { emote: EmoteId }>
  | WithEnvelope<'poke:send', 1, { targetId: PlayerId | null }>
  | WithEnvelope<'avatar:update', 1, { avatar: AvatarData; name: string }>
  | WithEnvelope<'chat:message', 1, { text: string }>
  | WithEnvelope<'chat:nearby', 1, { text: string }>
  | WithEnvelope<'chat:direct', 1, { targetId: PlayerId; text: string }>
  | WithEnvelope<'whiteboard:stroke', 1, { stroke: Stroke }>
  | WithEnvelope<'shot:hit', 1, { targetId: PlayerId; dmg: number }>
  | WithEnvelope<'ping:send', 1, { targetId: PlayerId; intent?: PingIntent }>
  | WithEnvelope<'zombie:state', 1, { state: ZombieState }>
  | WithEnvelope<'snapshot:request', 1>
  | WithEnvelope<
      'snapshot:offer',
      1,
      { target: PlayerId; state: SerializedOfficeState; seqTable: Record<PlayerId, number> }
    >
  | WithEnvelope<'world:constants', 1, { constants: WorldConstants }>
  | WithEnvelope<'world:map', 1, { map: WorldMap }>
  | WithEnvelope<'world:characters', 1, { configs: CharacterConfigs }>
  | WithEnvelope<'world:objects', 1, { objects: WorldObjects }>
  | WithEnvelope<'desk:claims', 1, { claims: Record<string, string>; claimants?: Record<string, DeskClaimant> }>;

export type NetEventKind = NetEvent['kind'];

// --- PROTOCOL table (versions, schemas, authority) ---

export type Authority = 'local' | 'host' | 'server';

export type ProtocolEntry = {
  v: number;
  // zod 3's `ZodTypeAny` (output `any`); zod 4's `ZodTypeAny` outputs `unknown`.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  schema: z.ZodType<any>;
  authority: Authority;
  /** `'room'` goes to every other peer; `'target'` only to the event's `targetId`. */
  route: 'room' | 'target';
};

export const PROTOCOL: Record<NetEventKind, ProtocolEntry> = {
  'presence:position': { v: 1, schema: ZPresencePosition, authority: 'local', route: 'room' },
  'presence:status': { v: 1, schema: ZPresenceStatusPayload, authority: 'local', route: 'room' },
  'presence:seat': { v: 1, schema: ZPresenceSeat, authority: 'local', route: 'room' },
  'presence:pose': { v: 1, schema: ZPresencePose, authority: 'local', route: 'room' },
  'presence:held': { v: 1, schema: ZPresenceHeld, authority: 'local', route: 'room' },
  'spell:cast': { v: 1, schema: ZSpellCast, authority: 'local', route: 'room' },
  'spell:effect': { v: 1, schema: ZSpellEffectPayload, authority: 'server', route: 'room' },
  'office:props': { v: 1, schema: ZOfficePropsPayload, authority: 'server', route: 'room' },
  'presence:hand': { v: 1, schema: ZPresenceHand, authority: 'local', route: 'room' },
  'emote:send': { v: 1, schema: ZEmoteSend, authority: 'local', route: 'room' },
  'poke:send': { v: 1, schema: ZPokeSend, authority: 'local', route: 'room' },
  'avatar:update': { v: 1, schema: ZAvatarUpdate, authority: 'local', route: 'room' },
  'chat:message': { v: 1, schema: ZChatMessage, authority: 'local', route: 'room' },
  'chat:nearby': { v: 1, schema: ZChatNearby, authority: 'local', route: 'room' },
  'chat:direct': { v: 1, schema: ZChatDirect, authority: 'local', route: 'target' },
  'whiteboard:stroke': { v: 1, schema: ZWhiteboardStroke, authority: 'local', route: 'room' },
  'shot:hit': { v: 1, schema: ZShotHit, authority: 'local', route: 'room' },
  'ping:send': { v: 1, schema: ZPingSend, authority: 'local', route: 'target' },
  'zombie:state': { v: 1, schema: ZZombieStatePayload, authority: 'host', route: 'room' },
  'snapshot:request': { v: 1, schema: ZSnapshotRequest, authority: 'local', route: 'room' },
  'snapshot:offer': { v: 1, schema: ZSnapshotOffer, authority: 'local', route: 'room' },
  // ponytail: the inbound router doesn't check authority; only the realtime server filters client copies of every server-authority kind, so other channels trust every peer.
  'world:constants': { v: 1, schema: ZWorldConstantsPayload, authority: 'server', route: 'room' },
  'world:map': { v: 1, schema: ZWorldMapPayload, authority: 'local', route: 'room' },
  'world:characters': { v: 1, schema: ZWorldCharactersPayload, authority: 'local', route: 'room' },
  'world:objects': { v: 1, schema: ZWorldObjectsPayload, authority: 'local', route: 'room' },
  'desk:claims': { v: 1, schema: ZDeskClaimsPayload, authority: 'server', route: 'room' },
};

/** The one player who receives `event`, or null when it goes to the whole room. */
export function recipientOf(event: NetEvent): PlayerId | null {
  if (PROTOCOL[event.kind].route !== 'target') {
    return null;
  }
  // Private traffic without a target goes nowhere rather than to the room; '' matches no client.
  return (event as { targetId?: PlayerId }).targetId ?? '';
}

// --- Validation ---

const ZEnvelope = z.object({
  kind: z.string(),
  v: z.number(),
  actorId: z.string(),
  seq: z.number(),
  t: z.number(),
});

export type ValidationResult =
  | { ok: true; event: NetEvent }
  | { ok: false; reason: 'envelope' | 'unknown-kind' | 'schema'; detail?: unknown };

export function validateNetEvent(input: unknown): ValidationResult {
  const env = ZEnvelope.safeParse(input);
  if (!env.success) return { ok: false, reason: 'envelope', detail: env.error };
  const def = PROTOCOL[env.data.kind as NetEventKind];
  if (!def) return { ok: false, reason: 'unknown-kind' };
  const payload = def.schema.safeParse(input);
  if (!payload.success) return { ok: false, reason: 'schema', detail: payload.error };
  return { ok: true, event: input as NetEvent };
}

export function versionMismatch(event: NetEvent): boolean {
  const def = PROTOCOL[event.kind];
  if (!def) return true;
  return def.v !== event.v;
}
