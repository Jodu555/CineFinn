# CineFinn Sync System — Design, Implementation & Usage Handoff

> **Purpose.** This is the implementation-level handoff for the CineFinn **Sync System**. It describes the behavior that exists today in the legacy Express/Socket.IO server and Vue SPA client, including known defects, and then maps that behavior onto the target Hono TypeScript server and Nuxt 4 Vue TypeScript SSR client.
>
> **Audience.** An AI or developer porting the feature. Read this document as a behavioral contract first and as a design document second. Do not "clean up" behavior marked **Implemented / parity quirk** unless a section explicitly says it is safe to change.

| Item | Value |
|---|---|
| Document version | 1.0 |
| Document date | 2026-12-06 |
| Legacy source revision | `dec76454` |
| Target architecture revision | `origin/v2` at `d672399f` |
| Legacy server | `CineFinnServer-TS-Rewrite/` (Express 4 + Socket.IO 4 + `@jodu555/mysqlapi`) |
| Legacy client | `vite-ts-vue-client/` (Vue 3 + Pinia + Vue Router + Vite) |
| Target server | `/tmp/opencode/CineFinnV2/apps/CineFinnServer` (Hono 4 + `@hono/node-server` + Socket.IO 4) |
| Target client | `/tmp/opencode/CineFinnV2/apps/CineFinnClientNuxt` (Nuxt 4 + Vue 3 + Pinia + SSR) |

---

## Table of contents

1. [How to read this document](#1-how-to-read-this-document)
2. [System overview](#2-system-overview)
3. [Domain model and data types](#3-domain-model-and-data-types)
4. [Database model](#4-database-model)
5. [Server REST API](#5-server-rest-api)
6. [Socket.IO protocol](#6-socketio-protocol)
7. [Client architecture and behavior](#7-client-architecture-and-behavior)
8. [End-to-end scenarios](#8-end-to-end-scenarios)
9. [Usage guide](#9-usage-guide)
10. [Acceptance test matrix](#10-acceptance-test-matrix)
11. [Known defects and parity quirks](#11-known-defects-and-parity-quirks)
12. [Porting to Hono + Nuxt 4 SSR](#12-porting-to-hono--nuxt-4-ssr)
13. [Appendices](#13-appendices)

---

## 1. How to read this document

### 1.1 Labels used

| Label | Meaning |
|---|---|
| **Implemented** | This is what the legacy code actually does at revision `dec76454`. |
| **Intended** | Behavior implied by comments, history, or surrounding design, but not reliably implemented. |
| **Parity quirk** | A defect or oddity that is part of the current observable contract. Preserve it only if strict parity is required; otherwise fix it deliberately and update tests. |
| **Target mapping** | How to express the same behavior in Hono/Nuxt. This is not a new feature request. |

### 1.2 Source map

| Concern | Legacy file(s) |
|---|---|
| Sync socket handlers | `CineFinnServer-TS-Rewrite/src/sockets/sync.socket.ts` |
| REST room endpoints | `CineFinnServer-TS-Rewrite/src/routes/room.ts` |
| Room DB conversion and authorization helpers | `CineFinnServer-TS-Rewrite/src/utils/room.utils.ts` |
| Socket auth / initialization | `CineFinnServer-TS-Rewrite/src/sockets/index.ts` |
| General client socket events | `CineFinnServer-TS-Rewrite/src/sockets/client.socket.ts` |
| Watch-progress write path | `CineFinnServer-TS-Rewrite/src/utils/watchManager.ts` |
| Room table schema | `CineFinnServer-TS-Rewrite/src/utils/database.ts` |
| Shared DB types | `Types/src/database.ts` |
| Shared class/entity types | `Types/src/classes.ts` |
| CLI recovery | `CineFinnServer-TS-Rewrite/src/utils/commands.ts` |
| Client sync store | `vite-ts-vue-client/src/stores/sync.store.ts` |
| Sync parent/list/room views | `vite-ts-vue-client/src/views/Sync/{Sync.vue,SyncList.vue,SyncRoom.vue}` |
| Room card | `vite-ts-vue-client/src/components/Sync/RoomCard.vue` |
| Player and event surface | `vite-ts-vue-client/src/components/Watch/ExtendedVideo.vue` |
| Client socket singleton/types | `vite-ts-vue-client/src/utils/socket.ts` |
| Auth/socket bootstrap | `vite-ts-vue-client/src/main.ts`, `src/stores/auth.store.ts`, `src/App.vue` |
| Router and beta gate | `vite-ts-vue-client/src/router/index.ts`, `src/views/Sync/Sync.vue` |

### 1.3 Important reading rule

Several names are misleading:

- `getRoomCheckIfExists(roomID, socket)` **ignores `roomID`** and re-reads `socket.sync?.ID`.
- `sync-create` checks `if (!room)` on a **Promise**, so the uniqueness check almost never rejects a create.
- The server type for `sync-create` says `ID: number`, but the real client sends `ID: string`.
- `sync-video-info` is used in **both directions** and is registered only inside the heads-up REST request, not in `initialize()`.
- The room list endpoint intentionally returns rooms **without** `entityInfos`, while the room detail endpoint includes it.
- The client's `currentRoom` getter can return `undefined` even though it is typed as a room object.

The detailed sections call out each of these.

---

## 2. System overview

### 2.1 What sync does

CineFinn Sync is a **watch-party room** feature:

1. An authenticated user opens a room (a numeric room code generated in the browser).
2. Other authenticated users join with that code.
3. The room has one **owner** and any number of **viewers**.
4. The owner selects a series and a movie/episode/language. These selections are persisted in the room row and broadcast to the other connected room members.
5. The owner's player becomes the authority for playback. Play/pause and seek/skip actions are relayed to viewers as imperative events.
6. A viewer who joins (or reloads) asks the owner for the current playback position through a **heads-up** REST request, then applies that position locally.
7. Rooms are deleted when their last member leaves or disconnects.

There is no server-side playback clock, no periodic state reconciliation, and no server-owned "current time". The owner's browser is the clock and the event source.

### 2.2 Actors

| Actor | Identity | Capabilities |
|---|---|---|
| Authenticated client | `auth.user` from socket handshake; REST `auth-token` | Create, join, leave, list rooms, view room detail |
| Room owner | Member with `role === 1` | Select series, select entity/language, play/pause/seek, promote a viewer |
| Room viewer | Member with `role === 0` | Receive selection/playback events, request heads-up, leave |
| Server | Express/Socket.IO process | Persist room metadata, authorize owner actions, relay events |
| Owner player | `ExtendedVideo` in owner browser | Responds to `sync-video-info` with current time and playing state |
| CLI operator | Server stdin command manager | Reset a room owner manually |

### 2.3 Component diagram

```text
┌────────────────────────────── Browser (legacy Vue SPA) ──────────────────────────────┐
│                                                                                       │
│  Sync.vue (parent)                                                                     │
│    ├─ listens: sync-update-rooms, sync-message                                        │
│    ├─ beta gate: settings.enableBetaFeatures.value                                   │
│    └─ <router-view>                                                                   │
│         ├─ SyncList.vue ── RoomCard.vue                                               │
│         └─ SyncRoom.vue                                                               │
│              ├─ AutoComplete (series, owner only)                                     │
│              ├─ EntityListView (movies/seasons/episodes, owner only)                  │
│              ├─ EntityActionsInformation (language, prev/next, owner only)            │
│              ├─ ExtendedVideo (player; owner canPlay=true, viewer canPlay=false)      │
│              └─ socket listeners: sync-video-action, sync-selectSeries,               │
│                                  sync-video-change, sync-video-info, watchListChange   │
│                                                                                       │
│  Pinia: sync.store (roomList, currentRoomID, loading, isOwner)                        │
│         watch.store (currentSeries, currentMovie/Season/Episode/Language, videoSrc)   │
│         index.store (all series metadata)                                             │
└───────────────────────────────────────┬───────────────────────────────────────────────┘
                                        │ Socket.IO (client auth) + REST
                                        ▼
┌────────────────────────────── Express + Socket.IO server ────────────────────────────┐
│                                                                                       │
│  auth middleware / socket auth                                                        │
│    REST: auth-token header (query also accepted by helper)                            │
│    Socket: handshake.auth = { type: 'client', token }                                 │
│                                                                                       │
│  /room REST router                          sockets/sync.socket.ts                    │
│    GET /room                                sync-create, sync-join, sync-leave         │
│    GET /room/:id                            sync-selectSeries, sync-promote           │
│    GET /room/:id/headsup                    sync-video-change, sync-video-action      │
│                                                                                       │
│  MySQL table sync_rooms                                                            │
│    ID | seriesID | entityInfos (JSON text) | members (JSON text) | created_at         │
└───────────────────────────────────────────────────────────────────────────────────────┘
```

### 2.4 Key invariants (as implemented)

1. **Authentication is mandatory** for REST room endpoints and for sync socket handlers.
2. **Room codes are client-generated**, not server-generated. The client uses a random numeric string; the server accepts whatever ID arrives.
3. **The server persists room membership and selection** in `sync_rooms`, but it does not persist playback position or owner connection identity.
4. **The owner is the only authority for video changes and actions.** The server checks the owner role for `sync-selectSeries`, `sync-promote`, `sync-video-change`, and `sync-video-action`.
5. **The server relays events to connected sockets only.** There is no offline delivery, no event log, and no replay after reconnect.
6. **Heads-up is a pull from a viewer to the owner's live socket**, mediated by a REST request that can wait up to 15 seconds.
7. **One owner is the intended invariant**, but the implementation can temporarily create zero-owner or multi-owner states after failures (see §11).
8. **Rooms are not password-protected.** Anyone authenticated who knows or guesses the room code can join.
9. **The beta gate is client-side only.** Disabling beta hides the routes/UI; it does not disable the REST or socket endpoints.
10. **No automatic rejoin on Socket.IO reconnect.** A socket that reconnects is a new server-side socket and is no longer in the room until it emits `sync-join` again (the legacy client does not do this).

### 2.5 Feature inventory

Implemented:

- Beta-gated `/sync` area.
- Room list with series title, relative age, member count, join button.
- Room creation with a random numeric code.
- Join by room code.
- Room detail display and automatic refresh on broadcasts.
- Member table with role names (`Owner` / `Viewer`).
- Owner-only promotion of a viewer to owner.
- Owner-only series selection via autocomplete.
- Owner-only movie / season / episode selection.
- Owner-only language selection.
- Persistent `seriesID` and `entityInfos` (`season`, `episode`, `movie`, `lang`).
- Owner playback relay (`play`, `pause`, pause/play at an absolute time).
- Owner skip relay (keyboard skip, double-tap skip, intro/outro button, timeline seek).
- Viewer heads-up synchronization on room mount.
- Owner response to heads-up with `{ currentTime, isPlaying }`.
- Last-member leave/disconnect deletes the room.
- Owner leave/disconnect promotes `members[0]` if no role-1 member remains.
- CLI command `sync set owner <RoomID> <UserUUID>`.

Not implemented (do not assume):

- Room passwords / invites.
- Server-side playback clock or drift correction.
- Chat.
- Spectator mode without joining.
- Rejoin on reconnect.
- REST room creation.
- Durable action history or late-joiner event replay.
- Per-room rate limits or ownership transfer acceptance.
- Server enforcement of the beta setting.
- Server-side validation that a submitted series/entity exists.

---

## 3. Domain model and data types

### 3.1 Terminology

| Term | Meaning |
|---|---|
| **Room / sync room** | A persisted row in `sync_rooms` plus the set of connected sockets whose `socket.sync.ID` equals the row's `ID`. |
| **Room code / room ID** | Public numeric string used in the URL and all room events. Not a DB primary key in the legacy schema. |
| **Member** | `{ UUID, name, role }` stored as JSON in the room row. `UUID` is the account UUID. |
| **Owner** | Member with `role === 1`. Intended to be exactly one per room. |
| **Viewer** | Member with `role === 0`. |
| **Series ID** | Legacy CineFinn series identifier string, e.g. `c5ea6cb7`. Not a target-v2 UUID. |
| **Entity infos** | The selected playback coordinates: `{ season, episode, movie, lang }`. |
| **Selection** | The series plus entity infos currently stored in the room. |
| **Action** | An imperative playback event (`sync-playback`, `sync-skip`, `sync-skipTimeline`). |
| **Heads-up** | Viewer-initiated request to the owner's live player for current time and playing state. |
| **Room update** | The broadcast `sync-update-rooms`, which tells clients to re-fetch the room list (and, if in a room, its detail). |

### 3.2 Shared TypeScript types (legacy)

From `Types/src/database.ts`:

```ts
export interface DatabaseSyncRoomEntityInfos {
    season: number;
    episode: number;
    movie: number;
    lang: Langs;
}

export interface DatabaseSyncRoomMember {
    UUID: string;
    name: string;
    role: number;
}

export interface DatabaseSyncRoomItem {
    ID: string;
    seriesID: string;
    entityInfos?: string;   // JSON.stringify(DatabaseSyncRoomEntityInfos)
    members: string;        // JSON.stringify(DatabaseSyncRoomMember[])
    created_at: number;
}

export interface DatabaseParsedSyncRoomItem {
    ID: string;
    seriesID: string;
    entityInfos?: DatabaseSyncRoomEntityInfos;
    members?: DatabaseSyncRoomMember[];
    created_at: number;
}
```

From `Types/src/classes.ts`:

```ts
export type Langs =
    | 'GerDub' | 'GerSub'
    | 'EngDub' | 'EngSub'
    | 'JapDub'
    | 'EngSubK' | 'GerSubK'
    | 'GerSubC' | 'EngSubC';

export interface timeUpdateObject {
    series: string;
    season: number;
    episode: number;
    movie: number;
    time: number;
    force: boolean;
}

export interface Segment {
    ID: string;
    season: number;
    episode: number;
    movie: number;
    time: number;
    watched: boolean;
}
```

The socket payload types in `CineFinnServer-TS-Rewrite/src/types/session.ts`:

```ts
export type VideoAction = 'sync-playback' | 'sync-skip' | 'sync-skipTimeline';

interface ClientToServerEvents {
    'sync-create': (obj: { ID: number }) => void;          // real client sends string
    'sync-join': (obj: { ID: number }) => void;            // real client sends string
    'sync-leave': (obj: { ID: number }) => void;           // real client sends string
    'sync-selectSeries': (obj: { ID: number }) => void;    // real client sends string
    'sync-promote': (obj: { userUUID: string }) => void;
    'sync-video-change': (obj: {
        season: number;
        episode: number;
        movie: number;
        langchange: Boolean;
        lang: Langs;
    }) => void;
    'sync-video-action': (obj: {
        action: VideoAction;
        value: boolean | string;
        time?: string;
    }) => void;
    'sync-video-info': (obj: {
        currentTime: number;
        isPlaying: boolean;
    }) => void;
}
```

From `vite-ts-vue-client/src/utils/socket.ts` (client-side event names):

```ts
interface ClientToServerEvents {
    'sync-update-rooms': () => void; // server -> client, but declared on the client event map
    'sync-message': (obj: { type: 'success' | 'error'; message: string }) => void;
    'sync-video-action': (obj: { action: string; value: boolean | number; time?: number }) => void;
    'sync-selectSeries': (obj: { ID: string }) => void;
    'sync-video-change': (obj: {
        season: number;
        episode: number;
        movie: number;
        langchange: boolean;
        lang: Langs;
    }) => void;
    'sync-video-info': () => void;
}
```

> **Use the runtime payload shapes in this document, not the TypeScript declarations.** The server declarations have `number` for room IDs and `string` for action time; the client sends `string` room IDs and numeric times. The code relies on loose equality/coercion in several places.

### 3.3 Entity coordinate semantics

`entityInfos` is a coordinate system over the legacy `Serie` object:

```ts
interface Serie {
    ID: string;
    title: string;
    movies: SerieMovie[];       // 0-based array; public movie number is 1-based
    seasons: SerieEpisode[][];  // array of seasons, each an array of episodes
    // ...
}

interface SerieMovie {
    filePath: string;
    primaryName: string;
    secondaryName: string;
    langs: Langs[];
    subID: string;
}

interface SerieEpisode {
    filePath: string;
    primaryName: string;
    secondaryName: string;
    season: number;   // season number as shown to users
    episode: number;  // episode number as shown to users
    langs: Langs[];
    subID: string;
}
```

Rules:

| Field | Meaning | Valid values |
|---|---|---|
| `movie` | **1-based** movie number within `currentSeries.movies`. It is used as `movies[movie - 1]`. | `1..movies.length`, or `-1` |
| `season` | Season number as stored on episodes. | Season number, or `-1` |
| `episode` | Episode number within the season. | Episode number, or `-1` |
| `lang` | Selected audio/subtitle language. | `Langs` string |
| all three numeric fields `-1` | Nothing selected. | `-1,-1,-1` |

Selection combinations used by the client:

- Movie selected: `movie = N`, `season = -1`, `episode = -1`.
- Episode selected: `movie = -1`, `season = S`, `episode = E`.
- Nothing selected: `movie = -1`, `season = -1`, `episode = -1`.
- Language-only change: same numeric coordinates, `langchange = true`, new `lang`.

The room row does **not** store a `watchableEntity` UUID in the legacy model. It stores the numeric coordinates and language. The target-v2 model stores a `watchableEntity_UUID`; see §12.7 for the mapping decision.

### 3.4 Room codes

Legacy client generation (`sync.store.ts`):

```ts
const ID = String(Math.round(Math.random() * 10000));
useSocket().emit('sync-create', { ID });
```

Properties:

- Type: string.
- Range: `"0"` through `"10000"` inclusive (`Math.round` makes 0 and 10000 half as likely as interior values).
- The server stores it in a `varchar(64)` column.
- The server does not generate, validate, reserve, or guarantee uniqueness.
- `GET /room` hides codes where `parseInt(ID) <= 0`, so code `"0"` is effectively invisible in the room list.
- `GET /room/:id` parses with `parseInt`, so `/room/12abc` addresses room `12`; `/room/abc` becomes `NaN` and returns "Room not found!".
- Direct URL `/sync/0` is still routable; the list simply will not show room `0`.
- A malicious client can send any string as the ID to `sync-create`/`sync-join`, including non-numeric values. The REST list filter will hide non-positive/non-numeric IDs.

### 3.5 Member identity and roles

```ts
interface DatabaseSyncRoomMember {
    UUID: string;   // account UUID from auth
    name: string;   // account username
    role: number;   // 1 = owner, 0 = viewer
}
```

- Membership is keyed by account UUID, not socket ID.
- This means the same account opening a second tab cannot join the same room (duplicate member check), and two sockets for the same account in a room are not supported.
- Leaving filters **all** members with that UUID, not just the leaving socket.
- A socket's `socket.sync` is a separate piece of state: `{ ID: string }` (set by create/join).
- The account may have a socket in a room while not being a member of that room's member array after a failed create/join; this produces `undefined.find(...)` errors in owner checks.

### 3.6 Room timestamps

- The room row contains `created_at`, intended as Unix epoch milliseconds (`Date.now()`).
- The app also sets `created_at: new Date().getTime()` on create.
- `RoomCard` wraps it with `new Date(Number(room.created_at))` and formats a relative time every 5 seconds.
- The legacy table schema uses `mysqlapi`'s `timestamps.createdAt` option. The exact SQL column type is managed by the library; the application treats `created_at` as numeric milliseconds.
- `created_at` is never updated by the sync code.

---

## 4. Database model

### 4.1 Legacy `sync_rooms` schema

From `CineFinnServer-TS-Rewrite/src/utils/database.ts`:

```ts
database.createTable('sync_rooms', {
    options: {
        timestamps: {
            createdAt: true,
        },
    },
    ID: {
        type: 'varchar(64)',
        null: false,
    },
    seriesID: {
        type: 'varchar(64)',
        null: false,
    },
    entityInfos: {
        type: 'TEXT',
    },
    members: {
        type: 'TEXT',
    },
});
```

Equivalent application-level shape:

| Column | Type | Null | Notes |
|---|---|---|---|
| `ID` | `varchar(64)` | no | Public room code. **Not a primary key in this schema.** No unique constraint is declared. |
| `seriesID` | `varchar(64)` | no | Legacy series ID. Empty string until the owner selects a series. |
| `entityInfos` | `TEXT` | yes | JSON string of `{ season, episode, movie, lang }`, or NULL/`null`. |
| `members` | `TEXT` | yes | JSON string of `DatabaseSyncRoomMember[]`. |
| `created_at` | managed by `timestamps.createdAt` | — | Unix ms timestamp used by UI. |

Critical schema consequences:

- There is **no unique index** on `ID`; duplicate room rows can exist.
- `getSyncRoom(ID)` uses `getOne({ ID })`, so with duplicates it returns an arbitrary/first row.
- `DELETE ... WHERE ID = ?` deletes **all** rows with that ID (depending on the library's delete semantics), because no PK is used.
- There is no foreign key to accounts or series.
- No cascade cleanup. Rooms survive server restarts and account deletion.

### 4.2 Serialization / deserialization

`CineFinnServer-TS-Rewrite/src/utils/room.utils.ts`:

```ts
async function getSyncRoom(ID: number) {
    if (ID == -1 || ID == undefined || isNaN(ID)) return false;

    const room = await database.get<DatabaseSyncRoomItem>('sync_rooms').getOne({ ID });

    return room != undefined ? roomToFullObject(room) : false;
}

function roomToFullObject(room: DatabaseSyncRoomItem): DatabaseParsedSyncRoomItem {
    let newRoom: any = {};
    newRoom.ID = room.ID;
    newRoom.seriesID = room.seriesID;
    newRoom.entityInfos = JSON.parse(room.entityInfos);
    newRoom.members = JSON.parse(room.members);
    newRoom.created_at = room.created_at;
    return newRoom as DatabaseParsedSyncRoomItem;
}

function fullObjectToDatabase(room: DatabaseParsedSyncRoomItem): DatabaseSyncRoomItem {
    const DBroom: DatabaseSyncRoomItem = {
        ID: room.ID,
        seriesID: room.seriesID,
        entityInfos: JSON.stringify(room.entityInfos),
        members: JSON.stringify(room.members),
        created_at: room.created_at,
    };
    return DBroom;
}
```

Behavioral details:

- `JSON.parse(null)` returns `null` (not an object); `JSON.parse(undefined)` throws. The create path can produce NULL/undefined `entityInfos`, so `room.entityInfos` is often `null` on a freshly created room.
- `JSON.parse` on corrupted TEXT throws and bubbles through REST/socket handlers.
- `getSyncRoom` rejects `-1`, `undefined`, and `NaN`. It does **not** reject `0`.
- `getSyncRoom` accepts a numeric argument but is often called with a string; MySQL/mysqlapi coercion makes this work in practice.
- `fullObjectToDatabase` always stringifies `members`; `entityInfos` can become `undefined` and be written as NULL/undefined depending on the DB layer.

### 4.3 Room row lifecycle

| Event | Row state |
|---|---|
| `sync-create` succeeds | New row: `ID`, `seriesID=''`, `members=[{owner}]`, `entityInfos=NULL/undefined`, `created_at=Date.now()`. |
| `sync-join` | `members` JSON updated with a new viewer. |
| `sync-selectSeries` | `seriesID` updated to the submitted string. `entityInfos` untouched. |
| `sync-video-change` | `entityInfos` JSON replaced with submitted object. |
| `sync-promote` | `members` roles rewritten: target `1`, everyone else `0`. |
| `sync-leave` / disconnect, room still non-empty | Leaving member filtered; if no role-1 member remains, `members[0].role = 1`; row updated. |
| `sync-leave` / disconnect, last member | Row deleted by `ID`. |
| Server restart | Row remains. No socket is in the room. Members remain stale until cleaned by a later action. |
| Owner browser closes without graceful disconnect | Row may remain with the owner still listed if the server never processes a disconnect (e.g., crash). On a clean Socket.IO disconnect, the normal leave path runs. |

### 4.4 REST projections

`GET /room`:

- Parses every row with `roomToFullObject`.
- Deletes `entityInfos` from the **in-memory parsed object** (not from the DB).
- Filters `parseInt(r.ID) > 0`.
- Returns `DatabaseParsedSyncRoomItem[]` with `members` as a real array and no `entityInfos`.

`GET /room/:id`:

- Returns the full parsed room, including `entityInfos`.
- `members` is a real array.
- Missing/invalid room calls `next(new Error('Room not found!'))`.

### 4.5 Target-v2 `syncRooms` schema (current target state)

From `/tmp/opencode/CineFinnV2/apps/CineFinnServer/src/database.ts`:

```ts
await database.createTable('syncRooms', {
    options: {
        timestamps: true,
        PK: 'UUID',
        K: ['series_UUID'],
    },
    UUID: UUID_FIELD,                    // varchar(40), NOT NULL
    series_UUID: UUID_FIELD,
    watchableEntity_UUID: UUID_FIELD,
    members: {
        type: 'json',
        null: false,
        json: true,
    },
});
```

From `/tmp/opencode/CineFinnV2/packages/Types/src/models/system.ts`:

```ts
export interface SyncRoom {
    UUID: string;
    series_UUID: string;
    watchableEntity_UUID: string;
    members: SyncRoomMember[];
}

export interface SyncRoomMember {
    UUID: string;
    username: string;
    role: number;
}
```

Differences that matter for the port:

| Legacy | Target v2 | Consequence |
|---|---|---|
| `ID` is a public numeric room code, not a PK | `UUID` is the DB primary key | Need a separate public code column, or change the client/URL contract to UUIDs. |
| `seriesID` is a legacy crawler ID | `series_UUID` is a target media UUID | Need an ID mapping/translation layer. |
| `entityInfos` stores numeric coordinates + language | `watchableEntity_UUID` identifies one specific watchable entity; language is part of the entity row | Need to either add `entityInfos` or derive all coordinates/language by joins. |
| `members` is JSON text | `members` is native JSON | Remove `JSON.stringify`/`JSON.parse` at the DB boundary. |
| Member field `name` | Member field `username` | Update client render code or map in one direction. |
| `created_at` only | `created_at` + `updated_at` (both numeric ms) | Map `created_at` directly; `updated_at` is extra. |
| No unique constraint on room code | `UUID` is PK | Better uniqueness, but does not preserve numeric code contract. |

The target v2 repository currently has the table and type **but no sync routes or socket handlers**. `syncRoomsTable` is exported and unused elsewhere. There is no `/room` route. See §12 for the full porting decision.

---

## 5. Server REST API

### 5.1 Mounting and authentication

From `CineFinnServer-TS-Rewrite/src/index.ts`:

```ts
app.use('/room', authHelper.authentication(), room_router);
```

All room endpoints require authentication. The legacy `AuthenticationHelper` accepts the token via the `auth-token` header and also via an `auth-token` query parameter. The client normally sends the header.

`AuthenticatedRequest.credentials.user` is the authenticated `User`:

```ts
interface User {
    UUID: string;
    username: string;
    email: string;
    settings: SettingsObject | string;
    role: Role; // Admin = 3, Mod = 2, User = 1
    activityDetails: ActivityDetails | string;
}
```

No room endpoint checks `user.role` beyond authentication. Any authenticated account can list rooms, inspect details, create through the socket, join, and call heads-up as a viewer.

### 5.2 `GET /room`

Purpose: return the room list for `SyncList.vue`.

Behavior (`src/routes/room.ts`):

```ts
router.get('/', async (req, res, next) => {
    const rooms = (await database.get<DatabaseSyncRoomItem>('sync_rooms').get())
        .map((r) => roomToFullObject(r));

    res.json(
        rooms
            .map((r) => {
                delete r.entityInfos;
                return r;
            })
            .filter((r) => parseInt(r.ID) > 0)
    );
});
```

Contract:

- Auth required.
- Method: `GET`.
- Path: `/room` (Express router mounted at `/room`).
- No query parameters.
- Response status: `200`.
- Response body: array of rooms.

Example:

```json
[
  {
    "ID": "4281",
    "seriesID": "c5ea6cb7",
    "members": [
      { "UUID": "0b7f...", "name": "Jodu555", "role": 1 },
      { "UUID": "9a1c...", "name": "TRyFlow", "role": 0 }
    ],
    "created_at": 1714425123456
  }
]
```

Important:

- `entityInfos` is removed; clients must fetch `/room/:id` for the selected movie/episode/language.
- Rooms with `parseInt(ID) <= 0` are omitted. This includes `"0"` and any non-numeric ID created by a custom client.
- Member UUIDs and usernames are exposed to every authenticated user for every room.
- No pagination, sorting, or filtering. Order is whatever the DB returns.
- If a row contains invalid `members` JSON, the whole endpoint throws.
- Error path: any thrown error is passed by Express to `ErrorHelper` (see §5.7). This handler does not call `next` explicitly, so Express 4 async errors may become unhandled depending on the wrapper; in practice the route is async and the server relies on its global handlers.

### 5.3 `GET /room/:id`

Purpose: return full room detail, including `entityInfos`.

Behavior:

```ts
router.get('/:id', async (req, res, next) => {
    const room = await getSyncRoom(parseInt(req.params.id));
    if (!room) {
        next(new Error('Room not found!'));
        return;
    }
    res.json(room);
});
```

Contract:

- Auth required.
- Path parameter `id` can be numeric or partially numeric; `parseInt` is used.
- Successful response: `200`, parsed room object.

Example:

```json
{
  "ID": "4281",
  "seriesID": "c5ea6cb7",
  "entityInfos": {
    "season": 1,
    "episode": 12,
    "movie": -1,
    "lang": "GerDub"
  },
  "members": [
    { "UUID": "0b7f...", "name": "Jodu555", "role": 1 },
    { "UUID": "9a1c...", "name": "TRyFlow", "role": 0 }
  ],
  "created_at": 1714425123456
}
```

Failure cases:

| Input | Internal result | Response |
|---|---|---|
| Missing room | `getSyncRoom` returns `false` | `next(new Error('Room not found!'))` → generic 500 |
| `id = "abc"` | `parseInt` → `NaN`; `getSyncRoom` returns `false` | same |
| `id = "-1"` | `getSyncRoom` rejects `-1` | same |
| `id = "12abc"` | `parseInt` → `12`; may return room 12 | `200` for room 12 |
| Corrupt JSON | `JSON.parse` throws | generic 500 / unhandled |

Note: a fresh room has `entityInfos: null` (or possibly a missing property depending on DB serialization), because `sync-create` does not initialize it. Clients use optional chaining.

### 5.4 `GET /room/:id/headsup`

Purpose: let a viewer ask the room owner's browser for the current playback position and playing state.

This is the most timing-sensitive endpoint in the sync system.

Behavior (`src/routes/room.ts`):

```ts
router.get('/:id/headsup', async (req, res, next) => {
    const room = await getSyncRoom(parseInt(req.params.id));

    if (!room) {
        next(new Error('Room not found!'));
        return;
    }

    console.log('Performing Room Headsup', room.ID);

    if (room.members.find((x) => x.UUID == req.credentials.user.UUID)?.role != 0) {
        next(new Error('You are either not in the room or the owner!'));
        return;
    }

    const sockets: any[] = await getIO().fetchSockets();

    const socket: ExtendedSocket = sockets.find((socket: ExtendedSocket) => {
        if (socket.sync?.ID == room.ID) {
            console.log('Found a room with', room.members, 'to the provided socket.sync', socket.sync, 'with the following auth', socket.auth);
            const owner = room.members.find((x) => x.UUID == socket.auth.user.UUID && x.role == 1);
            console.log('Owner Result:', owner);
            return owner != undefined;
        }
    });

    if (socket == null) {
        next(new Error('Owner connection currently not available!'));
        return;
    }

    const result = await new Promise<false | { currentTime: number; isPlaying: boolean }>((resolve, reject) => {
        const time = Date.now();
        const t = setTimeout(() => {
            console.log('Room Headsup timeout reached after ', Date.now() - time, 'ms');
            socket.removeAllListeners('sync-video-info');
            resolve(false);
        }, 15 * 1000);

        socket.on('sync-video-info', (obj) => {
            console.log('Room Headsup Answer took', Date.now() - time, 'ms');
            socket.removeAllListeners('sync-video-info');
            clearTimeout(t);
            resolve(obj);
        });

        socket.emit('sync-video-info');
    });

    if (result == false) {
        next(new Error('No response from rooms owner!'));
        return;
    }

    res.json(result);
});
```

Contract:

- Auth required.
- Requester must be **in the room's member array with role exactly `0`**. If not a member, or if the requester is the owner, error.
- The requester does not need to have a connected socket. Membership in the room row is sufficient.
- Server finds the **first connected socket** (via `getIO().fetchSockets()`) whose:
  - `socket.sync.ID` loosely equals `room.ID`, and
  - the socket's authenticated user UUID is a member with `role === 1`.
- If no such socket is connected: error `Owner connection currently not available!`.
- If found, server emits `sync-video-info` to that owner socket and waits.
- Owner client listener responds with:
  ```json
  { "currentTime": 123.45, "isPlaying": true }
  ```
- Server resolves on the first `sync-video-info` event from that remote socket, or after 15,000 ms.
- On resolution or timeout, `socket.removeAllListeners('sync-video-info')` is called on the remote socket.
- Response body: `{ currentTime: number, isPlaying: boolean }` with status `200`.
- Timeout: `next(new Error('No response from rooms owner!'))` → generic 500.
- Owner not connected: `Owner connection currently not available!` → generic 500.
- Requester owner/not member: `You are either not in the room or the owner!` → generic 500.

Sequence:

```text
Viewer browser                 Server                         Owner browser
     |                           |                                |
     | GET /room/4281/headsup    |                                |
     |-------------------------->|                                |
     |                           | find owner socket in room      |
     |                           | owner socket.emit('sync-video-info')
     |                           |------------------------------->|
     |                           |                                | read videoData
     |                           |<-------------------------------|
     |                           |    'sync-video-info' {time,isPlaying}
     |<--------------------------|                                |
     | 200 { currentTime, isPlaying }                             |
```

Edge cases / quirks:

- **No request correlation.** The event carries no request ID. Two concurrent heads-up requests to the same owner socket will both attach listeners; the first response calls `removeAllListeners`, so the second can time out.
- `removeAllListeners('sync-video-info')` also removes any other server-side listener for that event on that socket, not just this request's listener.
- The owner may have multiple sockets in the room only in corrupted/duplicate states; the first found is used nondeterministically.
- The owner client only responds if `isOwner` is true at the time of the event (`SyncRoom.vue` listener checks). If ownership was just promoted/demoted but the client has not refreshed the room, the responding socket may not match the DB role.
- `currentTime` is in **seconds** (HTMLVideoElement `currentTime`), not milliseconds.
- The endpoint can hold an HTTP request for 15 seconds. No rate limiting or locking.
- A viewer can use this endpoint without having a joined socket; only DB membership matters.

### 5.5 REST error behavior (legacy Express)

Room endpoints call `next(new Error(message))`. The server installs:

```ts
const errorHelper = new ErrorHelper();
app.use(errorHelper.install());
```

Using `@jodu555/express-helpers` v1.3.4, generic route errors:

- HTTP status: `500`.
- Development body:
  ```json
  {
    "success": false,
    "method": "GET",
    "path": "/room/4281/headsup",
    "error": {
      "message": "No response from rooms owner!",
      "stack": "..."
    }
  }
  ```
- Production body:
  ```json
  {
    "success": false,
    "message": "No response from rooms owner!"
  }
  ```
- Authentication failures use status `401` (from the auth helper), with its own body shape.

This matters because the legacy client reads `response.data.error.message` in `loadRooms` and `loadRoomInfo`. In production, `error` is missing, so the toast title is `undefined`. The client uses an Axios response interceptor that returns `error.response` instead of throwing, so it sees the 500 response but still takes the `else` branch.

For the port, either:

- preserve the exact legacy body and accept the client bug, or
- standardize on a single JSON error shape (recommended for the new client) and update the client to read `message`/`error.message`. This is a deliberate interface change, not a new sync feature.

### 5.6 CLI recovery command

From `CineFinnServer-TS-Rewrite/src/utils/commands.ts`:

```text
sync set owner <RoomID> <UserUUID>
```

Behavior:

1. Parse the room ID with `parseInt`.
2. Load the room; if missing, return `Room with <RoomID> ID not found`.
3. Find the member by UUID; if missing, return `User with <UserUUID> UUID not found in Room`.
4. Map all members: target gets `role = 1`, everyone else `role = 0`.
5. Update `members` JSON in the DB.
6. Broadcast `sync-update-rooms` to all client sockets.

This is an operator escape hatch for a stuck/no-owner room. It does not send a direct `sync-message` or update any socket's local `isOwner` beyond the room refresh.

### 5.7 Server logging

Sync handlers log:

- `Socket-Sync Connection: CLIENT <username> <socket.id>`
- `Socket-Sync DisConnection: CLIENT`
- `SOCKET with auth <username> sync-create ...`
- `SOCKET with auth <username> and room ... sync-selectSeries ...`
- `SOCKET with auth <username> sync-join ...`
- `SOCKET with auth <username> sync-leave ...`
- `SOCKET with auth <username> and room ... sync-video-change ...`
- `SOCKET with auth <username> and room ... sync-video-action ...`
- `Performing Room Headsup <roomID>`
- `Room Headsup timeout reached after <ms> ms`
- `Room Headsup Answer took <ms> ms`

These logs contain usernames, room IDs, member arrays, and auth objects (including tokens in `auth` when logged in the heads-up owner search). Do not copy this logging verbatim into production.

---

## 6. Socket.IO protocol

### 6.1 Connection and authentication

Server socket auth (`src/sockets/index.ts`):

```ts
io.use(async (socket: ExtendedSocket, next) => {
    const type = socket.handshake.auth.type;
    if (type === 'client') {
        const authToken = socket.handshake.auth.token;
        if (authToken && (await authHelper.getUser(authToken))) {
            socket.auth = {
                token: authToken,
                user: await authHelper.getUser(authToken),
                type,
            };
            return next();
        } else {
            next(new Error('Authentication error'));
        }
    }
    // scraper / sub / rmvc-emitter branches...
});

io.on('connection', async (socket: ExtendedSocket) => {
    const auth = socket.auth;
    if (auth.type == 'client') {
        socketInitClient(socket);
        socketInitSync(socket);
        socketInitRMVCEmitter(socket);
    }
    // ...
});
```

Client handshake:

```ts
socket.auth = { token: authToken, type: 'client' };
socket.connect();
```

Contract:

- `handshake.auth.type` must be `'client'` for sync.
- `handshake.auth.token` must be a valid auth token.
- On success, server sets `socket.auth = { token, user, type }` and calls `initialize(socket)` from `sync.socket.ts`.
- On failure, connection is rejected with `Error('Authentication error')`.
- `socket.auth.user` is the full `User` record.
- `auth.type` is logged uppercase.
- Only client sockets get sync handlers. Scraper/sub/rmvc sockets do not.
- The legacy client uses `autoConnect: false`; after successful `/auth/info`, it sets `socket.auth` and calls `socket.connect()`.

Target note: target-v2 uses `socket.data.auth` and handshake fields `authToken` + `uniqueID`, not `token`. See §12.

### 6.2 Per-socket state

```ts
interface ExtendedSocket extends Socket {
    auth: SocketAuthObject & { user: User; type: 'client' };
    sync?: { ID: string | number };
}
```

- `socket.sync` is assigned from the raw event payload (`{ ID }`) at the start of `sync-create` and `sync-join`.
- It is cleared only by `leave()` after a successful room lookup.
- It is **not** cleared when:
  - `sync-create` fails the uniqueness check,
  - `sync-join` finds no room,
  - `sync-join` finds the user already in the room,
  - a socket switches rooms without leaving.
- It is not persisted; reconnect gives a fresh socket with `sync === undefined`.

### 6.3 Event catalog

| Event | Direction | Auth / role | DB write | Broadcast |
|---|---|---|---|---|
| `sync-create` | client → server | authenticated client | Insert room | `sync-message` success to sender; `sync-update-rooms` to other clients |
| `sync-join` | client → server | authenticated client | Update `members` | `sync-update-rooms` to all clients |
| `sync-leave` | client → server | current room member (checked by ID) | Update/delete room | `sync-update-rooms` to all clients |
| `sync-selectSeries` | client → server | owner | Update `seriesID` | `sync-selectSeries` to same room except sender; `sync-update-rooms` to all except sender |
| `sync-promote` | client → server | owner | Update `members` | `sync-update-rooms` to all clients |
| `sync-video-change` | client → server | owner | Update `entityInfos` | `sync-video-change` to same room except sender (unless all -1 + `langchange=false`) |
| `sync-video-action` | client → server | owner | none | `sync-video-action` to same room except sender |
| `sync-video-info` | server → owner; owner → server | owner response | none | only inside `GET /room/:id/headsup` |
| `sync-update-rooms` | server → client | client only | none | sent by create/join/leave/select/promote/CLI |
| `sync-message` | server → client | target socket | none | success/error strings |
| `disconnect` | Socket.IO | any | leave if `socket.sync` | `sync-update-rooms` |

### 6.4 Shared helpers

#### `getSyncRoom(ID)`

```ts
async function getSyncRoom(ID: number) {
    if (ID == -1 || ID == undefined || isNaN(ID)) return false;
    const room = await database.get<DatabaseSyncRoomItem>('sync_rooms').getOne({ ID });
    return room != undefined ? roomToFullObject(room) : false;
}
```

- Returns `false` for invalid/missing.
- Returns a parsed room otherwise.
- No uniqueness assumption.

#### `getRoomCheckIfExists(roomID, socket)` — implemented bug

```ts
async function getRoomCheckIfExists(roomID: number, socket: ExtendedSocket) {
    const room = await getSyncRoom(socket.sync?.ID);

    if (!room) {
        socket.emit('sync-message', {
            type: 'error',
            message: 'The Room ID does not exist!',
        });
        return false;
    }

    return room;
}
```

**`roomID` is unused.** Every caller must have already set `socket.sync` or the function looks up `undefined`. This is why `sync-create`'s uniqueness check is broken and why join/leave depend on the order of `socket.sync = obj`.

#### `getRoomCheckIfExistsAndOwner(roomID, socket)` — implemented bug

```ts
async function getRoomCheckIfExistsAndOwner(roomID: number, socket: ExtendedSocket) {
    const room = await getRoomCheckIfExists(roomID, socket);
    if (room == false) return false;

    if (room.members.find((x) => x.UUID == socket.auth.user.UUID).role != 1) return false;

    return room;
}
```

- Calls the broken existence helper.
- Uses `.find(...).role` without optional chaining. If the user is **not a member** of the room (e.g., failed create, stale membership, switched rooms), this throws `TypeError: Cannot read properties of undefined (reading 'role')`.
- If the user is a member but not owner, returns `false` silently (no `sync-message`).
- If the user is owner, returns the room.

#### `roomToFullObject` / `fullObjectToDatabase`

See §4.2. These are pure-ish conversion helpers; they do not authorize, broadcast, or validate.

#### `toAllSockets(cb, filter)`

```ts
const toAllSockets = async (cb, filter = () => true) => {
    const sockets = await getIO().fetchSockets();
    sockets.filter(filter).forEach(cb);
};
```

- Uses the Socket.IO adapter's remote socket list.
- `filter` gets an `ExtendedRemoteSocket`; legacy code accesses `s.auth` even though modern Socket.IO exposes remote auth through adapter state. This works in the legacy deployment but is a porting hazard.
- No `await` inside the loop; emits are fire-and-forget.

### 6.5 Event: `sync-create`

Payload:

```json
{ "ID": "4281" }
```

Server handler:

```ts
socket.on('sync-create', async (obj) => {
    console.log('SOCKET with auth', auth.user.username, 'sync-create', obj);

    socket.sync = obj;

    //Check if room ID is unique
    const room = getSyncRoom(obj.ID);
    if (!room) {
        socket.emit('sync-message', {
            type: 'error',
            message: 'The Room ID is already occupied, please try again!',
        });
        return;
    }

    const roomObject: DatabaseParsedSyncRoomItem = {
        ID: String(obj.ID),
        seriesID: '',
        members: [
            {
                UUID: auth.user.UUID,
                name: auth.user.username,
                role: 1,
            },
        ],
        created_at: new Date().getTime(),
    };

    await database.get<DatabaseSyncRoomItem>('sync_rooms').create(
        fullObjectToDatabase(roomObject)
    );

    socket.emit('sync-message', {
        type: 'success',
        message: `Room with ID ${obj.ID} successfully created!`,
    });

    await toAllSockets(
        (s) => {
            s.emit('sync-update-rooms');
        },
        (s) => s.auth.type == 'client' && s.id != socket.id
    );
});
```

**Implemented behavior:**

1. `socket.sync = obj` happens **before any validation**.
2. `getSyncRoom(obj.ID)` is called without `await`; it returns a Promise, which is always truthy, so `if (!room)` is always false.
3. The uniqueness check therefore never rejects a duplicate; it proceeds to insert.
4. Room row is inserted with:
   - `ID = String(obj.ID)`,
   - `seriesID = ''`,
   - one member with the creator's UUID/name and `role = 1`,
   - `created_at = Date.now()`,
   - no `entityInfos` property.
5. Success `sync-message` is sent only to the creator.
6. `sync-update-rooms` is sent to all **other** client sockets, not the creator.
7. There is no acknowledgement, no returned room object, and no explicit error handling around the DB insert.

**Intended behavior (historical):**

From commit `54e59c93` and before the regression in `b357539d`, the check was:

```ts
const room = await database.get<DatabaseSyncRoomItem>('sync_rooms').getOne({ ID: obj.ID });
if (room) {
    socket.emit('sync-message', {
        type: 'error',
        message: 'The Room ID is already occupied, please try again!',
    });
    return;
}
```

The intended contract is: room codes must be unique; if a row already exists with that ID, emit the exact error string and do not create/join. The current implementation violates this. The port should implement the intended check (with `await`) unless strict bug-for-bug parity is required; even then, a unique DB constraint is advisable.

**Races / defects:**

- Two clients can create the same ID concurrently; both pass any pre-check and both insert.
- A failed (duplicate) create leaves `socket.sync` pointing at the existing room even though the creator is not a member. Subsequent owner checks can throw.
- `obj` is not validated. `undefined`/missing `ID` can throw in logging or DB insert.
- `ID` is not sanitized. Arbitrary strings are written.
- The creator's client fetches `/room` and `/room/:id` **after** emitting, without an ack, so the room may not be visible yet (see §7.4).
- The creator is excluded from `sync-update-rooms`, so it relies entirely on its own fetches.

### 6.6 Event: `sync-join`

Payload:

```json
{ "ID": "4281" }
```

Handler:

```ts
socket.on('sync-join', async (obj) => {
    console.log('SOCKET with auth', auth.user.username, 'sync-join', obj);
    socket.sync = obj;

    const room = await getRoomCheckIfExists(socket.sync?.ID, socket);

    if (!room) {
        return false;
    }

    if (room.members.find((x) => x.UUID == auth.user.UUID) !== undefined) {
        socket.emit('sync-message', {
            type: 'error',
            message: 'You are already in this room!',
        });
        return;
    }

    room.members.push({
        UUID: auth.user.UUID,
        name: auth.user.username,
        role: 0,
    });

    await database
        .get<Partial<DatabaseSyncRoomItem>>('sync_rooms')
        .update({ ID: room.ID }, { members: JSON.stringify(room.members) });

    await toAllSockets(
        (s) => {
            s.emit('sync-update-rooms');
        },
        (s) => s.auth.type == 'client'
    );
});
```

Contract:

- Sets `socket.sync` before validation.
- Looks up the room (via the broken helper, which uses `socket.sync.ID`).
- Missing room: emits `sync-message { type:'error', message:'The Room ID does not exist!' }` and returns `false`.
- Duplicate member by UUID: emits `sync-message { type:'error', message:'You are already in this room!' }` and returns. The client still navigates to the room (see §7.4).
- Otherwise appends a viewer with `role = 0`.
- Persists the entire `members` array as JSON.
- Broadcasts `sync-update-rooms` to **all** client sockets, including the joiner.

Quirks:

- If the user is already a member, the socket is not a member of the live room in the server's view? It is in the member array, so owner actions from that socket would actually pass if it were owner; but the handler returns before updating anything. The client may still show the room and think it joined.
- Joining while already in another room overwrites `socket.sync` but does **not** remove the user from the old room. The old room keeps a stale member and may retain an owner. This is possible if the client navigates directly to `/sync` while still in a room and joins another.
- Duplicate tabs for the same account are rejected by UUID; only one tab can be a member. The other tab can still have `socket.sync` set if it attempted and failed.
- If the room row is corrupt or has no `members`, `.find` throws.
- No ack; no room object returned.

### 6.7 Event: `sync-leave`

Payload:

```json
{ "ID": "4281" }
```

Handler:

```ts
socket.on('sync-leave', async (obj) => {
    if (obj.ID !== socket?.sync?.ID) {
        console.log('SOCKET with auth', auth.user.username, 'tried to leave room', obj.ID, 'but was not in it');
        socket.emit('sync-message', {
            type: 'error',
            message: 'You tried to leave a room that your ID is not enlisted in',
        });
        return;
    }
    await leave();
});
```

`leave()`:

```ts
const leave = async () => {
    if (socket.sync == undefined) return;

    console.log('SOCKET with auth', auth.user.username, 'sync-leave', socket.sync);

    const room = await getRoomCheckIfExists(socket?.sync?.ID, socket);
    if (room == false) return;

    // Filter leaving socket out of members
    room.members = room.members.filter((x) => x.UUID != auth.user.UUID);
    socket.sync = undefined;

    if (room.members.length == 0) {
        await database.get<Partial<DatabaseSyncRoomItem>>('sync_rooms').delete({ ID: room.ID });

        await toAllSockets(
            (s) => {
                s.emit('sync-update-rooms');
            },
            (s) => s.auth.type == 'client'
        );
        return;
    }

    // Check if Owner is still present
    if (!room.members.find((x) => x.role == 1)) {
        // Adding next on list to be Owner
        room.members[0].role = 1;
    }

    await database
        .get<Partial<DatabaseSyncRoomItem>>('sync_rooms')
        .update({ ID: room.ID }, { members: JSON.stringify(room.members) });

    await toAllSockets(
        (s) => {
            s.emit('sync-update-rooms');
        },
        (s) => s.auth.type == 'client'
    );
};
```

Contract:

- `sync-leave` requires the payload ID to **strictly equal** `socket.sync.ID`. The client sends a string; `socket.sync.ID` is a string after a normal create/join. A custom client sending a number gets the error.
- Mismatched ID error: `You tried to leave a room that your ID is not enlisted in`.
- `leave()` clears `socket.sync` only after a successful room lookup.
- Membership filtering is by account UUID, so all entries for that account are removed (in practice one).
- If the room becomes empty: delete row, broadcast `sync-update-rooms`, return.
- If a member remains but no `role === 1`: promote **the first member in array order** to owner. This is not necessarily the longest-tenured viewer or the previous second-in-command; it is simply `members[0]`.
- If multiple role-1 members exist (corruption), no promotion and multiple owners remain.
- Persist and broadcast to all client sockets.
- `disconnect` calls the same `leave()` if `socket.sync` is defined. Disconnect does not have an ID check.
- If the room no longer exists (e.g., stale socket after another process deleted it), `getRoomCheckIfExists` emits `The Room ID does not exist!` and returns `false`; `socket.sync` remains set because `leave()` returns before clearing it. A subsequent disconnect/leave can repeat.

Owner-leave examples:

| Before | Leaving | After |
|---|---|---|
| `[A(1), B(0), C(0)]` | A | `[B(1), C(0)]` |
| `[A(1), B(0)]` | A | `[B(1)]` |
| `[A(1)]` | A | Room deleted |
| `[A(1), B(1)]` (corrupt) | A | `[B(1)]`, no promotion needed |
| `[A(1), B(0)]` | B | `[A(1)]` |

### 6.8 Event: `sync-selectSeries`

Payload:

```json
{ "ID": "c5ea6cb7" }
```

Handler:

```ts
socket.on('sync-selectSeries', async (obj) => {
    const room = await getRoomCheckIfExistsAndOwner(socket.sync?.ID, socket);
    if (room == false) {
        return;
    }

    await database
        .get<Partial<DatabaseSyncRoomItem>>('sync_rooms')
        .update({ ID: room.ID }, { seriesID: String(obj.ID) });

    console.log('SOCKET with auth', auth.user.username, 'and room', socket.sync, 'sync-selectSeries', obj);

    await toAllSockets(
        (s) => {
            s.emit('sync-selectSeries', obj);
        },
        (s) => s.auth.type == 'client' && s.id != socket.id && s.sync?.ID == socket.sync?.ID
    );

    await toAllSockets(
        (s) => {
            s.emit('sync-update-rooms');
        },
        (s) => s.auth.type == 'client' && s.id != socket.id
    );
});
```

Contract:

- Owner only. Non-owner returns silently.
- Non-member can throw in `getRoomCheckIfExistsAndOwner` (see §6.4).
- Persists `seriesID` as `String(obj.ID)`.
- Does **not** validate that the series exists.
- Does **not** clear `entityInfos` server-side.
- Broadcasts `sync-selectSeries` with the exact payload to connected members of the same room except the sender.
- Broadcasts `sync-update-rooms` to all other client sockets (not just the room).
- The sender does not receive its own `sync-selectSeries`; it updates locally in `selectSeries`.
- The client is expected to follow with `sync-video-change` containing `-1,-1,-1` to clear the old selection; the server does not do this itself.

### 6.9 Event: `sync-promote`

Payload:

```json
{ "userUUID": "9a1c..." }
```

Handler:

```ts
socket.on('sync-promote', async ({ userUUID }) => {
    const room = await getRoomCheckIfExistsAndOwner(socket.sync?.ID, socket);
    if (room == false) {
        return;
    }

    if (room.members.find((x) => x.UUID == userUUID) == undefined) {
        socket.emit('sync-message', {
            type: 'error',
            message: 'The User you want to promote is not in this room!',
        });
    }

    room.members = room.members.map((x) => {
        if (x.UUID == userUUID) {
            x.role = 1;
        } else {
            x.role = 0;
        }
        return x;
    });

    await database
        .get<Partial<DatabaseSyncRoomItem>>('sync_rooms')
        .update({ ID: room.ID }, { members: JSON.stringify(room.members) });

    await toAllSockets(
        (s) => {
            s.emit('sync-update-rooms');
        },
        (s) => s.auth.type == 'client'
    );
});
```

Contract:

- Owner only. Non-owner returns silently.
- If target UUID is not a member: emits `The User you want to promote is not in this room!` **but does not return**. It still maps roles, sets everyone except the target to `0`, and persists.
  - If the target does not exist, the result is a room with **no owner** (everyone becomes `0`).
  - This is a serious implemented bug.
- If target exists: target `role = 1`, all others `role = 0` (single owner).
- No success message is emitted; clients learn via `sync-update-rooms`.
- Broadcasts to all client sockets, including non-room members.
- No confirmation/ack; the client shows a success toast immediately before the server result.

### 6.10 Event: `sync-video-change`

Payload:

```json
{
  "season": 1,
  "episode": 12,
  "movie": -1,
  "langchange": false,
  "lang": "GerDub"
}
```

Handler:

```ts
socket.on('sync-video-change', async (obj) => {
    const room = await getRoomCheckIfExistsAndOwner(socket.sync?.ID, socket);
    if (room == false) {
        return;
    }

    room.entityInfos = {
        season: obj.season,
        episode: obj.episode,
        movie: obj.movie,
        lang: obj.lang,
    };

    await database
        .get<Partial<DatabaseSyncRoomItem>>('sync_rooms')
        .update({ ID: room.ID }, { entityInfos: JSON.stringify(room.entityInfos) });

    console.log('SOCKET with auth', auth.user.username, 'and room', socket.sync, 'sync-video-change', obj);

    if (obj.season == -1 && obj.episode == -1 && obj.movie == -1 && obj.langchange == false) return;

    await toAllSockets(
        (s) => {
            s.emit('sync-video-change', obj);
        },
        (s) => s.auth.type == 'client' && s.id != socket.id && s.sync?.ID == socket.sync?.ID
    );
});
```

Contract:

- Owner only.
- Persists `entityInfos` even when all numeric fields are `-1`.
- If `season === -1 && episode === -1 && movie === -1 && langchange === false`, returns **after** the DB update and **before** broadcasting. This is the "clear selection" path; remote clients are not notified of the clear (see the client bug in §7.6).
- Otherwise broadcasts the exact payload to same-room clients except the sender.
- Does not validate entity existence or language validity.
- Does not include `seriesID`; the series is stored separately by `sync-selectSeries`.
- The broadcast payload includes `langchange`, which viewer handlers use only to decide whether to preserve current time in `handleVideoChange` (it actually passes `langchange` into the client method).

### 6.11 Event: `sync-video-action`

Payload examples:

```json
{ "action": "sync-playback", "value": true, "time": 123.45 }
{ "action": "sync-skip", "value": 130.0 }
{ "action": "sync-skip", "value": 900.0 }
```

Handler:

```ts
socket.on('sync-video-action', async (obj) => {
    const room = await getRoomCheckIfExistsAndOwner(socket.sync?.ID, socket);
    if (room == false) {
        return;
    }

    console.log('SOCKET with auth', auth.user.username, 'and room', socket.sync, 'sync-video-action', obj);

    await toAllSockets(
        (s) => {
            s.emit('sync-video-action', obj);
        },
        (s) => s.auth.type == 'client' && s.id != socket.id && s.sync && s.sync.ID == socket.sync?.ID
    );
});
```

Contract:

- Owner only.
- No DB write.
- Broadcasts to same-room clients except the sender.
- The filter has an extra `s.sync &&` truthiness check compared with other handlers.
- No validation of `action`, `value`, or `time`.
- `time` is optional depending on action.
- Actions:
  - `sync-playback`: `value` boolean; `time` absolute seconds. Client sets `video.currentTime = time` then plays/pauses.
  - `sync-skip`: `value` absolute seconds. Client sets `video.currentTime = value`.
  - `sync-skipTimeline`: same semantics as `sync-skip` in the current player. The legacy client never emits this string (see §7.6); it emits `sync-skip` even for timeline seeks.

### 6.12 Event: `sync-video-info` (heads-up response)

This event is **not registered in `initialize()`**. It exists only during a `GET /room/:id/headsup` request:

- Server → owner socket: `socket.emit('sync-video-info')` with no payload, as a request.
- Owner client listener:
  ```ts
  this.$socket.on('sync-video-info', () => {
      if (!this.isOwner) return;
      this.$socket.emit('sync-video-info', {
          currentTime: this.$refs.extendedVideoChild?.videoData?.currentTime || 0,
          isPlaying: this.$refs.extendedVideoChild?.videoData?.isPlaying || false,
      });
  });
  ```
- Server resolves the pending heads-up promise on the first response.
- If any other code emits `sync-video-info`, the server's sync initializer ignores it. Only the heads-up request's listener consumes it.
- There is no correlation ID, so concurrent requests are unsafe.

### 6.13 Server broadcast filters (exact)

| Broadcast | Filter |
|---|---|
| create update | `s.auth.type == 'client' && s.id != socket.id` |
| join update | `s.auth.type == 'client'` (includes sender) |
| leave/delete update | `s.auth.type == 'client'` |
| selectSeries event | `s.auth.type == 'client' && s.id != socket.id && s.sync?.ID == socket.sync?.ID` |
| selectSeries room update | `s.auth.type == 'client' && s.id != socket.id` |
| promote update | `s.auth.type == 'client'` (includes sender) |
| video-change event | `s.auth.type == 'client' && s.id != socket.id && s.sync?.ID == socket.sync?.ID` |
| video-action event | `s.auth.type == 'client' && s.id != socket.id && s.sync && s.sync.ID == socket.sync?.ID` |
| CLI owner reset | `s.auth.type == 'client'` |

Because `s.sync?.ID` is compared with loose `==`, string/number mismatches still match. `sync-leave` uses strict `!==` on the payload, unlike these filters.

### 6.14 Socket state machine

```text
                    socket connected + authenticated
                                  │
                                  ▼
                         AUTHENTICATED / NO ROOM
                         socket.sync = undefined
                                  │
             sync-create (always sets sync)     sync-join (always sets sync)
                                  │                         │
                                  ▼                         ▼
                      socket.sync = {ID}          socket.sync = {ID}
                      DB row created              DB member added
                                  │                         │
                                  └────────────┬────────────┘
                                               ▼
                                         IN ROOM
                                               │
              ┌────────────────────────────────┼────────────────────────────────┐
              │                                │                                │
     sync-selectSeries                 sync-video-*                    sync-leave/disconnect
     (owner only)                     (owner only)                    (member cleanup)
              │                                │                                │
              ▼                                ▼                                ▼
       DB seriesID updated             DB entityInfos / relay              member removed
                                                                                │
                                                                      room empty? delete
                                                                      no owner? promote first
                                                                                │
                                                                                ▼
                                                                         NO ROOM / socket.sync undefined
```

Failure branches:

- `sync-create` duplicate check fails (intended): `socket.sync` remains set but user is not a member. This is a **broken** state; owner checks can throw.
- `sync-join` missing room: `socket.sync` remains set; no membership. Same broken state.
- `sync-join` duplicate membership: `socket.sync` remains set; membership already exists; client may still navigate.
- `sync-leave` with mismatched ID: no state change.
- `leave()` missing room: emits error, returns without clearing `socket.sync`.
- `sync-promote` target missing: no owner after update.
- `sync-selectSeries`/`sync-video-change`/`sync-video-action` non-member: can throw (not a clean error).

### 6.15 Concurrency, transactions, and delivery

There are no transactions or optimistic-concurrency checks. The server performs read-modify-write on the entire `members` JSON array:

- Two simultaneous joins can both read the same array and write, losing one member.
- A join racing an owner leave can resurrect the old member list or lose the promotion.
- A promote racing a leave can write a stale owner set.
- A `sync-video-change` racing a second change can persist either selection, and broadcasts can arrive out of order.
- `getOne` with duplicate `ID` rows returns an arbitrary row; update/delete by `ID` may affect multiple rows.
- `toAllSockets` emits after DB writes but does not await client receipt. There is no retry or sequence number.
- Socket.IO preserves per-connection event order, but events from different clients/requests can interleave.

For the port, preserve the event semantics but consider a transaction/row lock only if it does not change the observable contract. The legacy system does not guarantee ordering across clients.

### 6.16 Exact server error strings

| Context | String |
|---|---|
| Duplicate create (intended, currently unreachable) | `The Room ID is already occupied, please try again!` |
| Create success | `Room with ID ${obj.ID} successfully created!` |
| Missing room on join/leave/check | `The Room ID does not exist!` |
| Duplicate join | `You are already in this room!` |
| Leave wrong room | `You tried to leave a room that your ID is not enlisted in` |
| Promote target missing | `The User you want to promote is not in this room!` |
| REST missing room | `Room not found!` |
| Heads-up requester owner/not member | `You are either not in the room or the owner!` |
| Heads-up no owner socket | `Owner connection currently not available!` |
| Heads-up timeout | `No response from rooms owner!` |
| Socket auth failure | `Authentication error` |

Note the grammar/spelling of the leave message is intentional legacy output; preserve it if strict parity matters.

---

## 7. Client architecture and behavior

This section describes the legacy Vue 3 SPA precisely: how the socket is created, how the sync store is shaped, what each view does, and which browser/player events produce which wire events. Section 8 turns this into end-to-end scenarios; Section 11 isolates defects.

### 7.1 Application bootstrap and authentication chain

Relevant files:

- `vite-ts-vue-client/src/main.ts`
- `vite-ts-vue-client/src/utils/socket.ts`
- `vite-ts-vue-client/src/stores/auth.store.ts`
- `vite-ts-vue-client/src/router/index.ts`

Startup order:

1. `main.ts` creates the Vue app, installs Pinia, Vue Router, SweetAlert2, AutoAnimate, and the socket plugin.
2. The socket plugin sets `app.config.globalProperties.$socket = useSocket()`.
3. `useSocket()` lazily creates a single Socket.IO client with `autoConnect: false`:
   ```ts
   let socket: ExtendedSocket | null = null;
   function useSocket() {
       if (socket == null) socket = io(useBaseURL(), { autoConnect: false }) as ExtendedSocket;
       return socket;
   }
   ```
4. `main.ts` registers global `connect_error` and `connect` handlers before mounting:
   ```ts
   socket.on('connect_error', async (err) => {
       const auth = useAuthStore();
       if (err.message.includes('Authentication') && socket.auth.type !== 'rmvc-emitter')
           await auth.authenticate(true);
   });

   socket.on('connect', () => {
       const auth = useAuthStore();
       if (socket.auth.type == 'client') auth.authenticate();
   });
   ```
5. The router `beforeEach` guard calls `auth.authenticate()` for any route with `meta.requiresLogin` when `auth.loggedIn` is false. On success it calls `next()`; on failure it redirects to `/login`.
6. `auth.authenticate()`:
   - reads `auth-token` from cookie or the store,
   - writes it into the shared Axios defaults (`auth-token` header),
   - calls `GET /auth/info`,
   - stores `UUID`, `username`, `email`, `role`, and settings,
   - sets `loggedIn = true`,
   - writes the token back to a 30-day cookie,
   - sets `socket.auth = { token, type: 'client' }`,
   - calls `socket.connect()`.

Consequences:

- A protected route waits for authentication, which also starts the socket. A sync page therefore normally has an authenticated socket by the time it mounts.
- The socket is a module-level singleton for the whole tab. It survives route changes, including leaving `/sync`.
- `socket.auth.type` is not set until `authenticate()` runs. The `connect_error` handler reads `socket.auth.type` without optional chaining; an error before the first authentication attempt would throw inside the handler.
- `logout()` disconnects the socket and clears the token/user, but it does not explicitly leave the sync room. The disconnect handler on the server performs the leave.

Login and re-authentication sequence:

```text
Login.vue mounted / route guard
        │
        ▼
auth.authenticate()
        │  GET /auth/info (auth-token)
        ▼
userInfo + settings + loggedIn=true
        │
        ▼
socket.auth = { token, type:'client' }
socket.connect()
        │
        ▼
server io.use -> socket.auth = { token, user, type }
        │
        ▼
server connection -> socketInitClient + socketInitSync
```

The `connect` handler calls `auth.authenticate()` again. This is intentional in the legacy client: it refreshes user/settings and re-applies `socket.auth` after a reconnect. It does **not** rejoin a sync room (see §7.10).

### 7.2 Routing and the beta gate

The sync area is a nested route:

```ts
{
    path: '/sync',
    component: () => import('@/views/Sync/Sync.vue'),
    meta: { requiresLogin: true },
    children: [
        { name: 'Sync', path: '', component: () => import('@/views/Sync/SyncList.vue'), meta: { requiresLogin: true } },
        { path: ':key', component: () => import('@/views/Sync/SyncRoom.vue'), meta: { requiresLogin: true } },
    ],
}
```

- `/sync` renders `SyncList.vue` inside `Sync.vue`.
- `/sync/:key` renders `SyncRoom.vue` inside `Sync.vue`.
- Both require login. There is no owner/viewer route guard; role is data, not a route permission.
- `Sync.vue` is the beta gate:
  ```vue
  <h1 v-if="!settings.enableBetaFeatures?.value" class="text-center mt-4 text-danger-emphasis">Work in Progress...</h1>
  <router-view v-if="settings.enableBetaFeatures?.value"> </router-view>
  ```
  The parent component is still mounted when beta is disabled, so its `sync-message` and `sync-update-rooms` listeners still run. The gate only hides the child list/room UI. The REST and socket endpoints remain fully usable.
- `Navigation.vue` always renders a `Sync` link to `/sync`. It does not check the beta flag.
- `App.vue` keys the top-level `<router-view>` by `JSON.stringify($route.query)`. Sync room identity is in `params.key`, not in query. Changing only `/sync/1234` to `/sync/5678` therefore does not force a remount of the same route component; a component instance can be reused. The normal UI path leaves the room first, which resets the store, but direct URL/link navigation can expose this.

### 7.3 The sync Pinia store

`vite-ts-vue-client/src/stores/sync.store.ts` uses the Pinia options API.

State:

| Field | Initial | Meaning |
|---|---|---|
| `loading` | `false` | Shared loading flag for list and detail fetches. |
| `roomList` | `[]` | Parsed room objects. List projection initially lacks `entityInfos`; detail fetch replaces a matching entry with the full object. |
| `currentRoomID` | `'-1'` | Public room code the client believes it is in, or `-1` when not in a room. It is a string. |

Getters:

```ts
isOwner(): boolean {
    if (this.currentRoom == undefined) return false;
    const userUUID = useAuthStore().userInfo.UUID;
    if (userUUID == undefined) return false;
    const memberObject = this.currentRoom.members?.find((x) => x.UUID == userUUID);
    if (memberObject == undefined) return false;
    return memberObject.role == 1;
}

currentRoom(state): DatabaseParsedSyncRoomItem {
    return state.roomList.find((r) => r.ID == state.currentRoomID) as DatabaseParsedSyncRoomItem;
}
```

Behavior:

- `currentRoom` is a **list lookup**, not a separate detail object. If the list does not contain the ID, the getter returns `undefined` despite its non-optional TypeScript cast.
- `isOwner` checks the current account UUID, not the socket. Any tab of the owner account reads as owner if the room list contains the owner role.
- `isOwner` is reactive with the store and auth user. It flips when `roomList` refreshes.
- `currentRoom.members` can be `undefined` before detail load; optional chaining handles that in `isOwner`, but `currentRoom.ID` access elsewhere is not guarded.

Actions in call order:

#### `createRoom()`

```ts
const ID = String(Math.round(Math.random() * 10000));
useSocket().emit('sync-create', { ID });
this.currentRoomID = ID;

await this.loadRooms();
await this.loadRoomInfo();

if (this.currentRoomID == ID) {
    const router = (await import('@/router')).default;
    await router.push('/sync/' + ID);
}
```

Important properties:

- The client invents the room code. The server does not return or confirm it.
- There is no acknowledgement. The two REST reads race the socket handler.
- `loadRoomInfo()` can reset `currentRoomID` to `'-1'` and redirect to `/sync` on a failed detail fetch, so a slow server insert turns creation into an unexplained return to the list.
- If `loadRoomInfo()` returns 200 but `loadRooms()` did not include the new room, `currentRoom` remains `undefined`; `createRoom` still navigates because it only checks `currentRoomID == ID`.
- `Math.round` makes `0` and `10000` half as likely as each interior value.

#### `joinRoom(ID)`

```ts
this.currentRoomID = ID;
await this.loadRoomInfo();

if (this.currentRoomID == ID) {
    useSocket().emit('sync-join', { ID });
    const router = (await import('@/router')).default;
    await router.push('/sync/' + ID);
}
```

Important properties:

- It fetches room detail **before** emitting the join. The member list therefore usually does not contain the joining user when the room view first mounts.
- If detail fetch fails, `currentRoomID` becomes `'-1'` and `loadRoomInfo` pushes `/sync`; the emit is skipped.
- If the socket is disconnected, Socket.IO buffers the emit by default and sends it after reconnect. The client may already have navigated to the room.
- There is no ack and no handling of the server's duplicate/missing-room error before navigation.
- `ID` is not validated or trimmed. An empty input sets `currentRoomID=''`, requests `GET /room/` (the list endpoint), and may still emit `sync-join` with an empty ID.

#### `leaveRoom()`

```ts
if (this.currentRoomID == '-1') return;
useSocket().emit('sync-leave', { ID: this.currentRoomID });
this.$reset();
await this.loadRooms();
const router = (await import('@/router')).default;
await router.push('/sync/');
```

Important properties:

- Emits leave, immediately resets local state (`loading=false`, `roomList=[]`, `currentRoomID='-1'`), reloads the list, and navigates to `/sync/`.
- It does not wait for a server ack. If the emit is lost or the room no longer exists, local state has already left.
- `$reset()` clears `roomList`; `loadRooms()` repopulates it.
- Calling `leaveRoom()` when `currentRoomID == '-1'` is a no-op, including no navigation.

#### `loadRooms()`

```ts
this.loading = true;
const response = await useAxios().get('/room/');
if (response.status === 200) {
    this.roomList = response.data;
    if (this.currentRoomID != '-1') await this.loadRoomInfo();
} else {
    useSwal({ /* toast */ title: `${response.data.error.message}` });
}
this.loading = false;
```

Important properties:

- The Axios instance has a response interceptor that returns `error.response` instead of rejecting. `response` can therefore be a 4xx/5xx response or `undefined` for a transport failure.
- On any non-200, it reads `response.data.error.message`. In production the legacy Express error body has no `error` object, so the toast title is `undefined`; if `response` itself is undefined, this line throws.
- If already in a room, every list reload also triggers a detail reload. `sync-update-rooms` uses this path, so room state is refreshed often.
- `loading` is shared; concurrent `loadRooms`/`loadRoomInfo` calls can flip it false while another request is still running.

#### `loadRoomInfo()`

```ts
this.loading = true;
const response = await useAxios().get('/room/' + this.currentRoomID);
if (response.status === 200) {
    const json = response.data;
    this.roomList = this.roomList.map((r) => {
        if (r.ID == json.ID) r = json;
        return r;
    });
} else {
    this.currentRoomID = '-1';
    useSwal({ /* toast */ title: `${response.data.error.message}` });
    const router = (await import('@/router')).default;
    await router.push('/sync');
}
this.loading = false;
```

Important properties:

- It only **replaces** an entry already present in `roomList`. It never inserts a missing room. A room hidden by the server-side list filter (for example ID `0`) can be fetched successfully but remain invisible/undefined in the client store.
- The success path does not validate that `json` is a room object; `/room/` (empty ID) returns an array, and `.ID` is `undefined`.
- The failure path resets `currentRoomID` and navigates to the list, even when called from a background `sync-update-rooms` refresh. A temporary failure while in a room kicks the user out locally.
- It uses `==` for ID comparison, so string/number IDs match.

#### `loadWatchList(ID)`

This action exists but is not used by the sync views. `SyncRoom.vue` calls the watch store's `loadWatchList` instead. It is dead code for the sync feature.

### 7.4 Room list view and room cards

`SyncList.vue`:

- Calls `loadRooms()` on mount.
- Shows a centered spinner while `loading`.
- Renders one join card, one create card, then `RoomCard` for every room in `roomList`.
- Join card is a form; `@submit.prevent="joinRoom(roomInputID)"`. No numeric validation, no trim.
- Create card button calls `createRoom()`.
- There is no confirmation, pagination, search, sorting, or filtering.

`RoomCard.vue`:

- Displays `getSeries(room.seriesID)?.title`, where `getSeries` searches the global index store's `series` array by loose ID equality.
- If the index has not loaded or the series is missing, the title is blank.
- Displays `Opend: {{ ago }} with {{ members.length }} user(s)`.
- Computes relative time from `new Date(Number(room.created_at))` every 5 seconds using `Intl.RelativeTimeFormat`. The interval is cleared in `unmounted`.
- Has a Join button calling `joinRoom(room.ID)`.
- Shows a raw debug object when `settings.developerMode.value` is true.

Because the server list projection removes `entityInfos`, the room card only knows the series and member count. It cannot show the selected episode/movie/language.

### 7.5 `SyncRoom.vue` composition and mount sequence

The room view combines three concerns in one component:

1. room management UI (leave, participant count, manage modal, promotion),
2. owner selection UI (series autocomplete, movies/seasons/episodes, language flags, prev/next),
3. the shared video player and all socket listeners.

Template structure:

```text
SyncRoom
├─ loading spinner (watchLoading || syncLoading)
├─ developer <pre> for role 3
├─ Modal "Sync Room <ID> Manager"
│   ├─ warning about demotion
│   └─ member table: username, role, Promote button (role 0 + isOwner only)
├─ header row
│   ├─ Leave Room
│   ├─ Active Sync Session card (member count, Manage)
│   └─ AutoComplete series (isOwner only)
├─ if currentSeries exists and ID != '-1'
│   ├─ if isOwner
│   │   ├─ EntityListView Movies
│   │   ├─ EntityListView Seasons
│   │   ├─ EntityListView Episodes (currentSeason != -1)
│   │   └─ EntityActionsInformation (language, prev/next)
│   └─ ExtendedVideo
│         inSyncRoom=true
│         canPlay=isOwner
│         events={ playback, skip, skipTimeline }
│         switchTo=switchTo
│         sendVideoTimeUpdate=sendVideoTimeUpdate
└─
```

`mounted()` sequence (approximately):

```text
mounted()
  │
  ├─ if currentRoom == undefined:
  │     await loadRooms()
  │     await joinRoom(String(route.params.key))
  │
  ├─ await selectSeries(currentRoom?.seriesID, false)
  │
  ├─ schedule setTimeout(800):
  │     ├─ if currentLanguage == room.entityInfos.lang:
  │     │     handleVideoChange(season, episode, movie, false, undefined, true)
  │     └─ else:
  │           handleVideoChange(season, episode, movie, true, room.entityInfos.lang, true)
  │     └─ if !isOwner:
  │           GET /room/<ID>/headsup
  │           poll videoLoading every 50 ms (max 60 s)
  │           after 200 ms trigger('sync-playback', isPlaying, currentTime)
  │
  ├─ register sync-video-action listener
  ├─ register sync-selectSeries listener
  ├─ register sync-video-change listener
  ├─ register sync-video-info listener
  └─ if isOwner: register watchListChange listener
```

Critical details:

- The `currentRoom == undefined` check only checks existence, not whether the store's room matches `route.params.key`. If the store already contains room A and the URL is `/sync/B`, the view does not join B; it continues with A. This can happen after direct link navigation while already in a room.
- On a direct deep link with an empty store, `loadRooms()` must complete before `joinRoom()` can fetch the detail. `joinRoom` then emits `sync-join` after the detail fetch. The room view can render before the server has added the member.
- `selectSeries(currentRoom?.seriesID, false)` is called even when the room has no selected series (`seriesID` initial value is `''`) or when the room is `undefined`. `loadSeriesInfo('')` requests `/index/` and leaves `currentSeries` undefined; it is not a crash in the current store implementation but is not a meaningful selection.
- The 800 ms timer is not stored or cleared. Navigation/leave before it fires can produce a heads-up request with `this.currentRoom` undefined, throwing at `` `/room/${this.currentRoom.ID}/headsup` ``.
- Listeners are registered synchronously after scheduling the timer, before the room selection is restored. They are registered after the first `await` chain, so early broadcasts during `loadRooms`/`joinRoom` can be missed.
- The `watchListChange` listener is registered **only if `isOwner` is true at mount time**. A viewer promoted later never gets this listener. An owner demoted later keeps it. `unmounted` never removes it.
- `sync-video-info` is registered unconditionally, but its handler exits immediately when `isOwner` is false at response time.

`showVideo`:

```ts
return currentSeries != undefined &&
       currentSeries.ID != '-1' &&
       (currentMovie !== -1 || currentSeason !== -1 || currentEpisode !== -1);
```

This is deliberately loose. It shows the player when any coordinate is set, even if the coordinate is incomplete. `videoSrc` is stricter: it needs a valid movie or both season and episode, otherwise it returns an empty URL. A half-selected state can therefore render a `<video>` with no source.

### 7.6 Series, entity, and language selection

#### Series selection

Owner autocomplete data is the entire index series list mapped to `{ value: title, ID }`. `AutoComplete.select` calls `selectSeries(id)`.

```ts
async selectSeries(ID: string, broadcast = true) {
    if (broadcast) {
        await this.$socket.emit('sync-selectSeries', { ID });
    }
    await this.loadSeriesInfo(ID);
    if (this.isOwner) {
        this.$socket.emit('getWatchList', { ID });
    }
    try {
        await this.handleVideoChange(-1, -1, -1);
    } catch (error) {
        console.error('selectSeries()', error);
    }
    await this.loadRoomInfo();
}
```

- `await this.$socket.emit(...)` awaits `undefined`, not server confirmation. `emit` is not a promise.
- `loadSeriesInfo` fetches `/index/:ID` and updates the global index store and `watch.currentSeries`.
- Owner-only `getWatchList` is a separate client socket feature that returns watch history segments for the series; the response updates `watchList` for owner UI.
- `handleVideoChange(-1,-1,-1)` clears the local selection. On the owner it emits `sync-video-change` with all `-1`; the server stores that but does not broadcast it. On a viewer receiving `sync-selectSeries`, this call rejects immediately because the viewer is not the owner (`!silent && !isOwner`), so the viewer keeps its old movie/episode selection until the next explicit change.
- `loadRoomInfo()` refreshes `seriesID` and `entityInfos` from the server.

#### Entity coordinate changes

| UI action | Code | Emitted `sync-video-change` |
|---|---|---|
| Click movie N | `changeMovie(N)`, if `N != currentMovie` | `{ season:-1, episode:-1, movie:N, langchange:false, lang:'GerDub' }` |
| Click currently selected movie | `handleVideoChange()` | `{ season:-1, episode:-1, movie:-1, ... }` — clears selection |
| Click season S | `changeSeason(S)`, if `S != currentSeason` | `{ season:S, episode:1, movie:-1, ... }` |
| Click currently selected season | `handleVideoChange()` | clears selection |
| Click episode E | `changeEpisode(E)` | `{ season:currentSeason, episode:E, movie:-1, ... }` |
| Click language | `changeLanguage(lang)` | current coordinates, `langchange:true`, `lang` |
| Next/prev | `switchTo(±1)` → `deepswitchTo` → `handleVideoChange` | next/previous movie or episode coordinates |

`handleVideoChange` in full:

```ts
handleVideoChange(season = -1, episode = -1, movie = -1, langchange = false, lang?: string, silent = false) {
    return new Promise<void>((resolve, reject) => {
        if (!silent && !this.isOwner) return reject(new Error('!silent && !this.isOwner'));
        if (langchange && this.currentLanguage == lang) return reject(new Error('langchange && this.currentLanguage == lang'));
        const video = document.querySelector('video');
        if (!video) return reject(new Error('!video'));

        let defaultLanguage = 'GerDub' as Langs;
        const wasPaused = video.paused;
        const prevTime = video.currentTime;

        this.sendVideoTimeUpdate(video.currentTime, true);
        !silent && this.$socket.emit('sync-video-change', {
            season, episode, movie, langchange,
            lang: langchange ? lang : defaultLanguage,
        });
        video.pause();

        setTimeout(() => {
            this.currentSeason = season;
            this.currentEpisode = episode;
            this.currentMovie = movie;

            if (this.entityObject && !this.entityObject.langs.includes(defaultLanguage) && !langchange) {
                defaultLanguage = this.entityObject.langs[0];
            }

            this.currentLanguage = (langchange ? lang : defaultLanguage) as Langs;
            setTimeout(() => {
                video.load();
                langchange ? (video.currentTime = prevTime) : (video.currentTime = 0);
                !wasPaused && video.play();

                this.loadRoomInfo();
                return resolve();
            }, 100);
        }, 200);
    });
}
```

Behavior and quirks:

- Non-owner, same-language, and missing-video calls reject. Callers do not always catch (for example `switchTo` from player controls for a viewer; `deepswitchTo` does not await).
- The local store coordinates are updated only after 200 ms; `loadRoomInfo()` is called after another 100 ms. The total is approximately 300 ms plus network.
- `sendVideoTimeUpdate(video.currentTime, true)` runs **before** the pause/change. In the sync room this writes nothing because it uses `route.query.id` (see §7.7).
- `defaultLanguage` is hard-coded to `GerDub`, not the user's `preferredLanguage` setting (the code has a TODO). If the selected entity lacks `GerDub`, the first language of the entity is used.
- On a language-only change, a missing/invalid `lang` is not validated. `currentLanguage` can become `undefined`; JSON serialization may omit `lang` and the room detail can lose the field.
- `video.load()` resets the media element. The `timeupdate` handler and `play`/`pause` handlers run again. For a remote viewer applying a server change, `video.play()` is not user-initiated and may be rejected by browser autoplay policy; the promise is not handled.
- If the component unmounts during the two timers, the timers still mutate the Pinia store and call `loadRoomInfo`.
- The method has a `silent` flag used by the remote handlers. `silent=true` suppresses the outgoing `sync-video-change` but still performs the local change.

#### Broadcast handlers

```ts
this.$socket.on('sync-selectSeries', async ({ ID }) => {
    this.selectSeries(ID, false);
    this.loadRoomInfo();
});

this.$socket.on('sync-video-change', async ({ season, episode, movie, langchange, lang }) => {
    this.handleVideoChange(season, episode, movie, langchange, lang, true);
    this.loadRoomInfo();
});
```

- Neither handler awaits `selectSeries`/`handleVideoChange`; `loadRoomInfo()` runs immediately, before the coordinate timers complete.
- On a viewer, `selectSeries(ID, false)` does not emit back (broadcast false), does not call `getWatchList` (not owner), and its clear attempt rejects, so old entity coordinates survive a series switch.
- On a viewer, `handleVideoChange(..., silent=true)` bypasses the owner check and applies the selection.
- On the owner, receiving these events should not normally happen because the server excludes the sender. A second owner socket (possible with duplicate ownership) can still send them.

### 7.7 Player integration and playback relay

`SyncRoom` passes to `ExtendedVideo`:

```vue
<ExtendedVideo
    ref="extendedVideoChild"
    v-show="showVideo"
    :events="{ playback: deepPlayback, skip: deepSkip, skipTimeline: deepSkipTimeline }"
    :inSyncRoom="true"
    :canPlay="isOwner"
    :switchTo="switchTo"
    :sendVideoTimeUpdate="sendVideoTimeUpdate"
/>
```

`ExtendedVideo` exposes `videoData` (reactive playback snapshot), `videoLoading`, and `trigger(action, value, time)`.

#### Outgoing owner events

```ts
deepPlayback(state: boolean, time: number) {
    if (!this.isOwner) return;
    this.$socket.emit('sync-video-action', { action: 'sync-playback', value: state, time });
}

deepSkip(time: number) {
    if (!this.isOwner) return;
    this.$socket.emit('sync-video-action', { action: 'sync-skip', value: time });
}

deepSkipTimeline(time: number) {
    if (!this.isOwner) return;
    this.$socket.emit('sync-video-action', { action: 'sync-skip', value: time });
}
```

The last method is a known defect: it logs and emits `sync-skip`, not `sync-skipTimeline`. The server and viewer support `sync-skipTimeline`, but the legacy owner never sends it.

`ExtendedVideo` raises these callbacks from:

| Player interaction | Callback | Payload |
|---|---|---|
| Native `play` event | `playback(true, video.currentTime)` | Absolute time |
| Native `pause` event | `playback(false, video.currentTime)` | Absolute time |
| Keyboard skip, double-tap, intro/outro button | `skip(targetTime)` | Absolute target time |
| Timeline seek on mouse-up | `skipTimeline(targetTime)` | Absolute target time |

The native `play`/`pause` callbacks fire for **all** playback changes, including those initiated by `handleVideoChange` (`video.pause()`, `video.play()`). On the owner, this can emit additional playback actions while changing episodes. The server relays each one.

#### Incoming viewer actions

```ts
this.$socket.on('sync-video-action', ({ action, value, time }) => {
    if (action == 'sync-playback') {
        this.$refs.extendedVideoChild?.trigger(action, value, time);
    } else if (action == 'sync-skip') {
        this.$refs.extendedVideoChild?.trigger(action, value);
    } else if (action == 'sync-skipTimeline') {
        this.$refs.extendedVideoChild?.trigger(action, value);
    }
});
```

`ExtendedVideo.trigger`:

```ts
if (action == 'sync-playback') {
    const video = document.querySelector('video');
    if (value) {
        video.currentTime = time;
        video.play();
    } else {
        video.currentTime = time;
        video.pause();
    }
}
if (action == 'sync-skip') this.skip(value, true, true);
if (action == 'sync-skipTimeline') this.skip(value, true, true);
```

- `sync-playback` sets the absolute time and then plays/pauses. It does not await media readiness. If the viewer's `readyState` is `HAVE_NOTHING`, assigning `currentTime` can throw `InvalidStateError`.
- `sync-skip`/`sync-skipTimeline` call `skip` with `server=true`, which bypasses the `canPlay` guard and suppresses the outgoing `events.skip` echo. It sets `video.currentTime` to the absolute value.
- The incoming handler does not validate that `value` is numeric or that `time` exists for playback.
- Viewer `canPlay=false` blocks local play/pause and timeline scrubbing; volume, mute, fullscreen, theater, picture-in-picture, and speed remain local. Speed changes are not synchronized and cause drift.
- Owner `canPlay=true`. Owner local play/pause/seek emits actions; the server excludes the owner from the relay, so the owner does not receive its own action.

#### Time-update path

```ts
sendVideoTimeUpdate(time: number, force = false) {
    this.$socket.emit('timeUpdate', {
        series: this.$route.query.id,
        movie: this.currentMovie,
        season: this.currentSeason,
        episode: this.currentEpisode,
        time,
        force,
    });
}
```

- `ExtendedVideo` throttles time updates to one per second (`TIME_UPDATE_THROTTLE = 1000`). `handleVideoChange` sends a forced update.
- In `/sync/:key`, `this.$route.query.id` is normally `undefined`. The general `timeUpdate` handler returns early when `series` is missing, so **sync-room watch progress is never persisted** by the legacy client, even though the code appears to send it.
- If a caller supplies `?id=<seriesID>` on the sync URL, `series` becomes that value and updates can be written to the user's watch history.
- The client emits `timeUpdate` for viewers too; with a query `id`, a viewer would write their own progress. The sync server does not validate room membership for `timeUpdate`.
- The server's general client handler ignores updates when `movie`, `season`, and `episode` are all `-1`.

### 7.8 Heads-up synchronization

Only viewers perform the initial heads-up pull. It happens in the 800 ms mount timer:

```ts
const response = await useAxios().get(`/room/${this.currentRoom.ID}/headsup`);
if (response.status === 200) {
    let i = 0;
    const inti = setInterval(() => {
        i += 50;
        if (!this.$refs.extendedVideoChild?.videoLoading) {
            clearInterval(inti);
            setTimeout(() => {
                this.$refs.extendedVideoChild?.trigger(
                    'sync-playback',
                    response.data.isPlaying,
                    response.data.currentTime
                );
            }, 200);
        }
        if (i > 1000 * 60) {
            clearInterval(inti);
        }
    }, 50);
}
```

Behavior:

- If the room has no video/selection, the player ref may exist but `videoLoading` may be false; `trigger` then tries to set `currentTime` on an empty video element.
- The poll waits until `videoLoading` is false (the player sets it false on `canplay`), then waits another 200 ms.
- The 60-second cap is `i > 60000`, where `i` increments by 50 every 50 ms; the cap is exactly 60 seconds.
- The interval is not cleared on unmount. It can fire after navigation.
- The viewer applies only one snapshot. There is no periodic drift correction; after the snapshot, the viewer is driven solely by live action events.
- The owner's `sync-video-info` handler returns the `ExtendedVideo.videoData` snapshot:
  ```ts
  currentTime: this.$refs.extendedVideoChild?.videoData?.currentTime || 0,
  isPlaying: this.$refs.extendedVideoChild?.videoData?.isPlaying || false,
  ```
  `videoData` updates on `timeupdate`, `play`, `pause`, `canplay`, `durationchange`, and `progress`. `isPlaying` is sampled from `!video.paused` during updates; it is usually fresh to within one second.
- The handler exits if `!isOwner` **at response time**. A newly promoted viewer may be picked by the server based on DB role but still think it is not the owner; it ignores the request and the viewer times out after 15 seconds. Conversely, a just-demoted owner may still respond, but the server will not select it because the server re-reads the DB role.
- Triggering `sync-playback` on a viewer can be blocked by browser autoplay policy because it is not a user gesture. The code does not catch the resulting promise rejection.

### 7.9 Room management and promotion UI

- The Manage button opens a modal with all current members.
- Role rendering: `role == 1` → `Owner`, everything else → `Viewer`.
- Promote buttons are visible only for `member.role == 0 && isOwner`.
- `promote(userUUID)` immediately shows a success toast (`You Promoted <name>`) and then emits `sync-promote`.
  - The toast is not evidence of success. The server may reject (target missing) or the emit may be lost.
- The server responds with `sync-update-rooms`; `Sync.vue` calls `loadRooms()`, which refreshes the room and recalculates `isOwner`.
- The current owner is demoted by the server. When the refresh arrives, the old owner's `isOwner` becomes false and `canPlay` flips false. The already-playing video is **not paused** by the prop change; it continues playing locally until the user pauses/closes. Local player controls are now blocked.
- The promoted viewer's `isOwner` becomes true and `canPlay` flips true. However:
  - the `watchListChange` listener was not registered at mount (it was viewer), so owner watch-history updates are not received;
  - the room's current playback position is whatever the viewer had; there is no ownership handoff snapshot;
  - the new owner can now select entities and emit actions.
- The modal remains open if the role changes; its buttons are reactive.

### 7.10 Notifications, errors, and loading

`Sync.vue` registers global handlers while the `/sync` parent is mounted:

```ts
this.$socket.on('sync-message', ({ type, message }) => {
    this.$swal({
        toast: true,
        position: 'top-end',
        showConfirmButton: false,
        timer: 3000,
        icon: type,
        title: `${message}`,
        timerProgressBar: true,
    });
});
```

- `type` is `'success'` or `'error'`; it is passed directly to SweetAlert's `icon`.
- All sync messages appear as top-end toasts for 3 seconds.
- `sync-update-rooms` triggers `loadRooms()`; while in a room that also triggers `loadRoomInfo()`.
- The parent is mounted for both list and room routes. If the user leaves `/sync` entirely, `unmounted` calls `off('sync-update-rooms')` and `off('sync-message')` without handler arguments, removing all listeners for those events.
- REST failures in `loadRooms`/`loadRoomInfo` use the same toast mechanism but read `response.data.error.message`; production error bodies can make the title `undefined`.
- REST failures in `SyncRoom` heads-up are not caught at all. A 500 from `/headsup` still has `response.status !== 200`, so the code silently does nothing. A transport failure returns `undefined` and throws on `.status`.
- There is no explicit connection-state indicator in the sync UI.

### 7.11 Leave, unmount, disconnect, and reconnect

Room leave paths:

1. **Leave Room button** → `syncStore.leaveRoom()`:
   - emits `sync-leave`,
   - resets local store,
   - reloads rooms,
   - navigates to `/sync/`.
2. **Route unmount** → `SyncRoom.unmounted()`:
   - removes four listeners,
   - calls `leaveRoom()` again.
   - If the button already reset `currentRoomID`, the second call is a no-op.
3. **Browser close / tab close / network loss** → Socket.IO `disconnect` on the server; the server calls `leave()` if `socket.sync` is set.
4. **Logout** → auth store calls `socket.disconnect()`; same server leave path.

Unmount details:

```ts
async unmounted() {
    this.$socket.off('sync-video-action');
    this.$socket.off('sync-selectSeries');
    this.$socket.off('sync-video-change');
    this.$socket.off('sync-video-info');
    await this.leaveRoom();
}
```

- `off(event)` with no handler removes **all** listeners for that event on the singleton socket, not just this component's.
- `watchListChange` is not removed.
- The 800 ms mount timer and the heads-up poll interval are not cleared.
- If the room was never loaded (`currentRoomID == '-1'`), `leaveRoom()` does nothing; the server may still have `socket.sync` from a failed create/join, and it remains until disconnect or another successful leave.

Reconnect details:

- On a transport drop, Socket.IO reconnects automatically (the client passes no reconnection options, so library defaults apply). The server treats the old connection's disconnect as a leave, removing the account from the room (and deleting the room if it was the last member).
- On reconnect, the client's `connect` handler calls `auth.authenticate()`, which refreshes the user and re-applies `socket.auth`, but does **not** emit `sync-join`.
- The new server socket has `socket.sync === undefined` and is not a member of any live room. The client UI still shows the old room and the old `isOwner` value from `roomList`.
- Owner actions then fail the server's room lookup, usually with `The Room ID does not exist!`; broadcasts never reach the reconnected socket. Viewers' heads-up requests fail with `Owner connection currently not available!` or time out.
- If the room was deleted on disconnect (last member), the room detail request starts failing and a later `sync-update-rooms` is not received; the UI can remain stale until a manual reload/navigation.
- No client code listens for `disconnect` to show an error, pause the player, or reset `currentRoomID`.

### 7.12 Client state summary

```text
Not authenticated
    │  authenticate()
    ▼
Socket connected, no room
    │
    ├─ createRoom ──► emit sync-create + fetch list/detail ──► /sync/:id
    │
    └─ joinRoom ────► fetch detail ──► emit sync-join ──► /sync/:id
                                                        │
                                                        ▼
                                              SyncRoom mounted
                                                        │
                      ┌─────────────────────────────────┼─────────────────────────────┐
                      │                                 │                             │
                owner: selection/actions       viewer: receive/heads-up        leave/unmount
                      │                                 │                             │
                      ▼                                 ▼                             ▼
              sync-video-change/action        sync-selectSeries/change/action     sync-leave
                      │                                 │                             │
                      └─────────────────────────────────┴──────────────► server room update
                                                                                      │
                                                                                      ▼
                                                                            /sync list, store reset
```

---

## 8. End-to-end scenarios

Each scenario states the legacy behavior at revision `dec76454`. "Target check" points to the acceptance row(s) in §10; it is not a new feature specification.

### 8.1 Login, REST auth, and socket auth

Preconditions: registered account, valid password, no existing cookie.

1. User opens `/login`. `Login.vue` mounts and calls `auth.authenticate(true)`; there is no cookie, so it logs out locally and stays on `/login`.
2. User submits credentials. `login()` posts `POST /auth/login`.
3. On 200, the client stores `response.data.token`, sets `loggedIn=true`, and calls `authenticate(true)`.
4. `authenticate` sets the `auth-token` header, calls `GET /auth/info`, saves user/settings, writes the cookie, sets `socket.auth={token,type:'client'}`, and calls `socket.connect()`.
5. The server socket middleware validates the token, sets `socket.auth={token,user,type}`, invokes `socketInitClient(socket)` and `socketInitSync(socket)`.
6. `authenticate(true)` pushes `/`.
7. The client `connect` handler calls `authenticate()` again, which refreshes `/auth/info` and calls `socket.connect()` (already connected; a no-op).

Legacy outcome:

- One authenticated socket.
- No room membership.
- Sync event handlers registered on the socket.
- A failed token emits Socket.IO `connect_error` with `Authentication error`; the client tries `authenticate(true)`, and on failure deletes the cookie, disconnects, and routes to `/login`.

Target check: AUTH-01, AUTH-02, SOCK-01.

### 8.2 Create a room (happy path, fast server)

Preconditions: authenticated, beta features enabled, no current room.

1. User opens `/sync`; `SyncList` calls `GET /room`.
2. User clicks Open. `createRoom()` generates `ID = String(Math.round(Math.random()*10000))`.
3. Client emits `sync-create {ID}` and sets `currentRoomID=ID`.
4. Client calls `GET /room` and then `GET /room/:ID`.
5. Server handler sets `socket.sync={ID}`, inserts a row with one owner member, emits `sync-message` success to the creator, and emits `sync-update-rooms` to all other client sockets.
6. If the detail fetch finds the row, `roomList` gains/replaces it; `currentRoom` resolves.
7. `createRoom()` sees `currentRoomID` still equal to `ID` and routes to `/sync/:ID`.
8. `SyncRoom` mounts with `currentRoom` defined, so it does not call `joinRoom`; it calls `selectSeries('')`, which leaves no series selected, then schedules the 800 ms restore timer.
9. The creator is the only member; `isOwner` is true. Participant card shows one participant.
10. List screens of other users refresh via `sync-update-rooms` and will show the new room after their `GET /room` completes.

Legacy outcome:

- Room row exists with `seriesID=''`, `entityInfos` NULL, owner member.
- Creator sees an empty room manager/player area.
- No success navigation if the detail request loses the race (see §8.3).

Target check: CREATE-01, CREATE-02, LIST-01, SOCK-02.

### 8.3 Create-room race and failed detail fetch

Preconditions: authenticated, slow DB/server or unlucky scheduling.

1. Client emits `sync-create` and immediately starts `GET /room` and `GET /room/:ID`.
2. The GETs arrive before the insert commits.
3. `GET /room` returns a list without the new room (200).
4. `GET /room/:ID` returns 500 `Room not found!`.
5. `loadRoomInfo`'s else branch sets `currentRoomID='-1'`, shows an error toast (in development "Room not found!"; in production the title is `undefined`), and pushes `/sync`.
6. `createRoom()`'s `if (this.currentRoomID == ID)` is false, so it does not navigate to the room.
7. The server may still create the room a moment later. It is visible to others and to the creator on the next list refresh.

Alternate race:

1. `GET /room` arrives before insert; `GET /room/:ID` arrives after insert.
2. Detail returns 200, but `loadRoomInfo` cannot insert into `roomList` because the list lacks the ID; `currentRoom` stays `undefined`.
3. `createRoom` navigates because `currentRoomID` is still the ID.
4. `SyncRoom.mounted` sees `currentRoom == undefined`, calls `loadRooms()` (now includes the room), then still calls `joinRoom(ID)`.
5. `joinRoom` fetches detail, emits `sync-join`, and receives `You are already in this room!` because the creator is already a member.
6. UI shows an error toast but remains in the room. `socket.sync` is set, so owner actions can still work.

Legacy outcome: a create can produce an error toast, a redirect, a duplicate-join error, or a delayed room. There is no transactional create-and-navigate guarantee.

Target check: CREATE-03, CREATE-04, ERR-01.

### 8.4 Join from the room list

Preconditions: authenticated; another account has created room `4281`; user is on `/sync`.

1. User clicks Join on the room card (or types `4281` in the join form).
2. `joinRoom('4281')` sets `currentRoomID='4281'`.
3. `GET /room/4281` returns detail. `loadRoomInfo` replaces the matching list entry.
4. Because `currentRoomID` is still `'4281'`, the client emits `sync-join {ID:'4281'}` and routes to `/sync/4281`.
5. Server sets `socket.sync`, finds the room, appends `{UUID, name, role:0}`, persists members, and emits `sync-update-rooms` to every client socket.
6. `Sync.vue` receives the update, calls `loadRooms()`; because `currentRoomID != '-1'`, it also calls `loadRoomInfo()`.
7. `SyncRoom` mounts before or after the update. If before, it already sees the room from step 3 but not itself in the member list; `isOwner` is false. If after, the member list includes the user.
8. Viewer receives series/entity state from the room detail and from future broadcasts. It does not emit its own selection.

Legacy outcome:

- User becomes a viewer (`role 0`).
- The initial member list may briefly omit the joining user.
- If the user was already a member (same account), the server emits `You are already in this room!` but the client still routes into the room; the socket has `sync` set and can act as the existing role.

Target check: JOIN-01, JOIN-02, JOIN-03, SOCK-03.

### 8.5 Direct deep link to a room

Preconditions: authenticated, room exists, fresh page load on `/sync/4281` (empty Pinia sync store).

1. `SyncRoom.mounted` sees `currentRoom == undefined`.
2. It awaits `loadRooms()`, then calls `joinRoom('4281')`.
3. `joinRoom` fetches detail, which succeeds and maps the room into the freshly loaded list.
4. Client emits `sync-join`, routes to the same path, and continues mounting.
5. Meanwhile the server adds the member and broadcasts.
6. `selectSeries(room.seriesID, false)` loads the selected series (possibly `''`), then calls `loadRoomInfo()`.
7. After 800 ms, the restore timer applies `entityInfos` and, for a viewer, performs heads-up.
8. If the room does not exist, step 3 fails, resets `currentRoomID`, toasts, and redirects to `/sync`; `SyncRoom` may briefly continue executing its mount chain during teardown.
9. If the room code is `0`, `GET /room` filters it out, so `roomList` never contains it; `loadRoomInfo` cannot insert it, `currentRoom` stays `undefined`, and the UI cannot render a normal room. A join may still be accepted by the server.

Legacy outcome: direct links work for normal codes when the room exists, but are race-prone and fail for ID `0`/hidden IDs. A deep link does not automatically join until after the first room detail fetch.

Target check: DEEP-01, DEEP-02, DEEP-03.

### 8.6 Owner selects a series, then an episode

Preconditions: owner in room; room has no selection; index series loaded.

1. Owner types in the autocomplete. The owner-only `AutoComplete` searches all index titles.
2. Owner selects title `X` with series ID `c5ea6cb7`.
3. `selectSeries('c5ea6cb7')` emits `sync-selectSeries {ID}`.
4. Server verifies owner, updates `seriesID`, broadcasts `sync-selectSeries` to same-room clients except sender, and broadcasts `sync-update-rooms` to all other clients.
5. Owner's client calls `loadSeriesInfo('c5ea6cb7')`, emits `getWatchList`, attempts `handleVideoChange(-1,-1,-1)` (clears), then `loadRoomInfo`.
6. Viewers receive `sync-selectSeries`, load series details, attempt to clear (reject because not owner), then refresh room detail.
7. Server has stored `seriesID`; its `entityInfos` is still whatever it was. In this scenario it was NULL, so no video.
8. Owner clicks Season 1. `changeSeason(1)` emits `{season:1,episode:1,movie:-1,langchange:false,lang:'GerDub'}`.
9. Server stores `entityInfos` and broadcasts `sync-video-change` to same-room viewers.
10. Owner's `handleVideoChange` sets local coordinates after 200 ms, changes language/source, reloads at time 0, and calls `loadRoomInfo`.
11. Viewer handler applies the same coordinates silently, loads the new source, and resumes if it was playing.
12. Owner clicks Episode 5. `changeEpisode(5)` emits `{season:1,episode:5,movie:-1,langchange:false,lang:'GerDub'}`; server broadcasts; both players switch to S1E5.

Legacy outcome:

- `seriesID` and `entityInfos` are persisted in the room.
- Viewers receive explicit changes but not the initial clear.
- The owner's series selection alone does not clear the viewers' old video. Until the owner selects an episode/movie, viewers can remain on the old selection.
- There is no validation that season 1/episode 1 or episode 5 exist.

Target check: SEL-01, SEL-02, SEL-03, SEL-04, SEL-05.

### 8.7 Owner changes language only

Preconditions: owner and viewer both playing S1E5 in `GerDub`.

1. Owner clicks the `EngDub` flag.
2. `changeLanguage('EngDub')` calls `handleVideoChange(1,5,-1,true,'EngDub')`.
3. `handleVideoChange` records `prevTime`, sends a forced time update, emits `sync-video-change` with the same coordinates and `langchange:true`, and pauses.
4. Server stores `entityInfos` (same coordinates, new lang) and broadcasts.
5. Owner after 300 ms calls `video.load()`, restores `prevTime` rather than 0, and resumes if it was playing.
6. Viewer receives the event, silently calls `handleVideoChange` with `langchange:true`; it also preserves `prevTime` and resumes.
7. If the new language is not present on the entity, the player still sets `currentLanguage` to the requested value; `videoSrc` falls back to `entityObject.langs[0]` if the requested language is absent, so the visible language and room `lang` can diverge.

Legacy outcome: language switch is synchronized with position preservation, but no validation and potential fallback mismatch.

Target check: SEL-06, SEL-07.

### 8.8 Owner plays, pauses, and seeks

Preconditions: owner and viewer on the same movie/episode; both loaded.

1. Owner clicks play. Native `play` fires `deepPlayback(true, currentTime)`; owner emits `sync-video-action {action:'sync-playback', value:true, time}`.
2. Server verifies owner and relays to same-room clients except sender.
3. Viewer handler calls `trigger('sync-playback', true, time)`: sets `currentTime=time`, calls `play()`.
4. Viewer native `play` fires its own `deepPlayback`; `isOwner` is false, so nothing is emitted.
5. Owner pauses at 120.4 s. `deepPlayback(false, 120.4)` → server → viewer sets time 120.4 and pauses.
6. Owner presses `→` (skip +5). `ExtendedVideo.skip` computes 125.4, calls `events.skip(125.4)` before moving locally; `deepSkip` emits `sync-skip` with 125.4. Server relays. Viewer sets `currentTime=125.4`.
7. Owner drags the timeline to 50%. On mouse-up, `events.skipTimeline(percent*duration)` emits `sync-skip` (because of the naming bug) with the absolute target. Viewer sets that time.
8. Owner's own player moves locally; the server excludes the owner from the action broadcast, so there is no echo.

Legacy outcome:

- Play/pause are absolute-time commands, not deltas.
- Skip is absolute.
- Timeline seek is indistinguishable from keyboard skip on the wire.
- Network loss drops actions; there is no resend, sequence number, or periodic correction.
- Viewer speed changes, buffering, and tab throttling create drift that is only corrected by the next action.

Target check: ACT-01, ACT-02, ACT-03, ACT-04, ACT-05.

### 8.9 Viewer joins while the owner is already playing

Preconditions: owner is in a room with a selected episode, playing at 300 s. Viewer has the room code.

1. Viewer navigates to `/sync/:code` or joins from the list.
2. Viewer's room detail loads; `currentRoom` may or may not include itself yet.
3. Viewer mounts the player and restores `entityInfos` silently; the video begins loading at time 0 (unless the room selection is absent/incomplete).
4. After 800 ms, viewer calls `GET /room/:code/headsup`.
5. Server verifies the viewer is a member with role 0.
6. Server finds the first connected client socket in the room whose authenticated account has role 1.
7. Server emits `sync-video-info` (no payload) to that owner socket and waits up to 15 s.
8. Owner's listener checks `isOwner` and emits `{currentTime: 300, isPlaying: true}`.
9. Server resolves the HTTP request with that object.
10. Viewer polls `videoLoading` every 50 ms until false, waits 200 ms, then calls `trigger('sync-playback', true, 300)`.
11. Viewer seeks to 300 s and plays.

Legacy outcome:

- Viewer reaches the owner's current position within roughly 1–16 seconds depending on player readiness and owner response.
- If the owner is not connected to a socket in the room, the request fails with `Owner connection currently not available!` and the viewer stays at 0.
- If the owner's client is connected but does not consider itself owner, the request times out after 15 s with `No response from rooms owner!`.
- If the viewer has no player/video element, the trigger may do nothing or throw on `currentTime`.
- The heads-up is one-shot; there is no later reconciliation.

Target check: HEAD-01, HEAD-02, HEAD-03, HEAD-04, HEAD-05.

### 8.10 Owner promotes a viewer

Preconditions: room `[A(owner), B(viewer)]`; B is connected and in the room.

1. A opens Manage, sees B as Viewer, clicks Promote.
2. A's client immediately shows `You Promoted B` success toast.
3. A emits `sync-promote {userUUID:B}`.
4. Server verifies A is owner; finds B; maps roles: B→1, everyone else→0; persists; broadcasts `sync-update-rooms` to all clients.
5. A and B receive the update; `loadRooms` refreshes list and room detail.
6. A's `isOwner` becomes false, `canPlay` becomes false; B's `isOwner` becomes true, `canPlay` becomes true.
7. B now sees owner selection UI and can emit owner actions. A sees viewer UI and cannot select.
8. B's player was already playing its local position. There is no automatic catch-up or pause of A.
9. B's `watchListChange` listener was not registered at mount (B was a viewer). B can still call `getWatchList` later through `selectSeries`; the response has no listener and is ignored.

If the target UUID is not in the room:

1. Server emits `The User you want to promote is not in this room!`.
2. Server **does not return**; it maps all members to role 0 (target matches nobody) and persists.
3. Broadcast refresh leaves the room with no owner.
4. A's client already showed success; then the error toast appears.
5. No one can promote or select until the CLI `sync set owner` command is used.

Legacy outcome: promotion works only for a valid target; invalid targets corrupt the room's ownership.

Target check: PROM-01, PROM-02, PROM-03, PROM-04.

### 8.11 Owner leaves

Preconditions: room `[A(owner), B(viewer), C(viewer)]`, all connected.

1. A clicks Leave Room.
2. Client emits `sync-leave {ID}`, resets local store, reloads list, routes to `/sync/`.
3. Server's `sync-leave` sees the ID equals `socket.sync.ID`, calls `leave()`.
4. Server removes every member with A's UUID, clears `socket.sync`, sees remaining `[B(0),C(0)]`.
5. No role-1 member remains, so server sets `members[0].role=1`; B becomes owner.
6. Server persists members and broadcasts `sync-update-rooms`.
7. A's `SyncRoom.unmounted` calls `leaveRoom()` again; `currentRoomID` is already `'-1'`, so no second emit.
8. B and C refresh; B sees owner UI, C remains viewer.

Legacy outcome: first remaining member in array order becomes owner. There is no election or acceptance. If the owner tab crashes and the server does not process a clean disconnect, the stale owner remains.

Target check: LEAVE-01, LEAVE-02, LEAVE-03.

### 8.12 Viewer leaves

Preconditions: room `[A(owner), B(viewer)]`.

1. B leaves via button or browser close.
2. Server removes B, clears `socket.sync`, row remains with A as owner.
3. Server broadcasts `sync-update-rooms`; A's participant count drops to one.
4. If B was the last member, the room is deleted instead.

Legacy outcome: view-only leave never changes ownership while another member remains.

Target check: LEAVE-04, LEAVE-05.

### 8.13 Last member leaves or disconnects

Preconditions: room `[A(owner)]`.

1. A closes the tab. Socket.IO disconnects.
2. Server's disconnect handler calls `leave()` because `socket.sync` is set.
3. `leave()` filters A → `members=[]`, clears `socket.sync`, deletes the row by `ID`, broadcasts `sync-update-rooms`, returns.
4. Other clients' room lists remove the room.
5. If the server never receives the disconnect (process crash, network partition without timeout), the row survives with a stale owner.

Legacy outcome: last-member cleanup is best-effort and depends on Socket.IO delivering `disconnect`.

Target check: LEAVE-06, LEAVE-07, LIFE-01.

### 8.14 Viewer attempts owner controls

Preconditions: room `[A(owner), B(viewer)]`; B's UI renders `canPlay=false` and hides selection UI.

1. B clicks the video play button. `ExtendedVideo.togglePlay` returns immediately because `!canPlay`.
2. B presses space/K. `skip`/`togglePlay` are blocked by `canPlay` (toggle) or return (skip).
3. B drags the timeline. `toggleScrubbing` returns immediately; no seek.
4. B clicks the Next Episode button. `switchTo(1)` → `deepswitchTo` → `handleVideoChange`; the promise rejects because B is not owner. The rejection is not caught here, producing an unhandled console error; no wire event is sent.
5. B clicks volume/fullscreen/speed. These work locally; speed changes are not synchronized.
6. A malicious client can emit `sync-selectSeries`, `sync-video-change`, `sync-video-action`, or `sync-promote` directly. The server checks owner role and silently ignores non-owners (or throws for non-members in the owner helper).

Legacy outcome: normal UI prevents viewer control, and server-side role checks are the real boundary. Player `canPlay` is not a security boundary.

Target check: AUTHZ-01, AUTHZ-02, AUTHZ-03.

### 8.15 Same account opens a second tab

Preconditions: account U is the owner in room `4281` in tab 1; opens `/sync/4281` in tab 2.

1. Tab 2 has its own socket and its own client store.
2. It loads room detail; the member list contains U with role 1, so tab 2's `isOwner` is true immediately.
3. It emits `sync-join`. Server sets `socket.sync={ID}`, then finds U already in `members` and emits `You are already in this room!`.
4. Tab 2 still routes into the room because `joinRoom` already navigated. Its `socket.sync` is set despite the duplicate rejection.
5. Tab 2's owner checks on the server pass because membership is by account UUID and role is 1. Both tabs can emit owner actions.
6. Tab 1 and tab 2 both receive room updates. They do not share local playback; each has its own video element. Actions from one are applied by the other via the server because the server only excludes the sender socket, not the same account's other sockets.

Legacy outcome: duplicate membership is rejected by UUID, but the rejected tab is still a functional owner because `socket.sync` was set before validation. The room can have two independent owner players. This is a defect, not intended multi-tab support.

Target check: JOIN-04, AUTHZ-04.

### 8.16 Socket reconnect during a room

Preconditions: owner A and viewer B in room; A's network drops briefly; Socket.IO reconnects.

1. Server processes A's disconnect: removes A from members, promotes B if needed, broadcasts.
2. A's client reconnects; `connect` fires; `auth.authenticate()` refreshes user and socket auth.
3. No `sync-join` is emitted.
4. A's UI still has `currentRoomID` and `roomList` from before the drop; it still shows the room and possibly `isOwner=true`.
5. If A was the only member, the room row was deleted. A's next owner action sends `sync-video-action`; server sees `socket.sync` undefined, `getSyncRoom(undefined)` returns false, emits `The Room ID does not exist!`.
6. If B remained and was promoted, A is no longer a member. A's actions still fail. B sees A disappear from the member list.
7. If A's reconnect is fast enough that the server has not yet processed the disconnect? Socket.IO can deliver both; ordering depends on transport. Usually disconnect is processed first, but races are possible.

Legacy outcome: no automatic rejoin. The room UI is stale and non-functional until manual rejoin/reload.

Target check: LIFE-02, LIFE-03, LIFE-04.

### 8.17 Server restart

Preconditions: room `[A(owner), B(viewer)]` in the DB; server process restarts.

1. All sockets disconnect. If the shutdown is graceful and disconnect handlers run, the room may be updated/deleted during shutdown.
2. If the process is killed before handlers run, the row remains with stale members and no connected sockets.
3. Clients reconnect after the server is back; the client does not emit `sync-join`.
4. The room list shows the stale room (if the row survived) with members who are not connected.
5. A viewer's heads-up fails with `Owner connection currently not available!`.
6. An owner reconnect still has `socket.sync===undefined` and cannot act until manual rejoin.
7. The stale row is only cleaned when a member later joins/leaves/acts in a way that triggers the leave flow, or by an operator/CLI/manual DB cleanup.

Legacy outcome: persistence outlives connections; there is no startup reconciliation.

Target check: LIFE-05, LIFE-06, OPS-01.

### 8.18 Duplicate room code / collision

Preconditions: room `4281` already exists.

1. A custom or buggy client emits `sync-create {ID:'4281'}`.
2. Server sets `socket.sync={ID}`.
3. The intended uniqueness check is broken:
   - `const room = getSyncRoom(obj.ID)` is not awaited, so it is a Promise (truthy);
   - `if (!room)` is always false;
   - the handler inserts a second row with the same ID.
4. `sync-message` says `Room with ID 4281 successfully created!`.
5. The creator is an owner in a duplicate row but not necessarily in the first row.
6. `GET /room` returns both rows (unless filtered), so the list can show duplicate cards with the same code.
7. `GET /room/4281` uses `getOne({ID})` and returns an arbitrary/first row; the client may display a room the creator is not a member of.
8. `sync-join` also uses the arbitrary row; membership checks and room updates operate on that row.
9. `DELETE WHERE ID=4281` (last member) can delete every duplicate row, depending on the DB library's delete semantics.
10. A race of two legitimate clients can cause this without malicious intent.

Intended behavior (historical): if a room with the ID already exists, emit `The Room ID is already occupied, please try again!` and do not create. The current code does not implement this.

Legacy outcome: duplicates are possible and corrupt list/detail/ownership semantics.

Target check: CREATE-05, DB-01, DB-02.

### 8.19 Room code `0`, non-numeric IDs, and partial numeric routes

1. Client creates `ID='0'` (possible with probability ~1/10001).
2. Server inserts the row; creator can create/join because `getSyncRoom(0)` accepts `0`.
3. `GET /room` filters `parseInt('0') > 0` → false, so the room is invisible in the list to everyone.
4. A direct `/sync/0` loads `GET /room/0` successfully (detail), but `loadRoomInfo` cannot insert it into `roomList`; `currentRoom` stays undefined and the UI cannot fully render; a join may still happen.
5. Custom client creates `ID='12abc'`. Server stores it; `GET /room` hides it because `parseInt('12abc')=12 > 0`? Actually `12 > 0` is true, so it is **not** hidden; the room card shows ID `12abc`. `GET /room/12abc` parses `12` and may return a different room with ID `12`, or no room.
6. `GET /room/abc` parses NaN → `getSyncRoom(NaN)` false → `Room not found!`.

Legacy outcome: numeric-string IDs are assumed but not enforced. Partial parse and list filtering produce mismatches.

Target check: ID-01, ID-02, ID-03.

### 8.20 Two viewers join simultaneously

Preconditions: room `[A(owner)]`; B and C join at the same time.

1. Both handlers read the room row with members `[A]`.
2. Both append themselves and write the entire members array.
3. Last write wins: either `[A,B]` or `[A,C]`, not both.
4. Both clients receive `sync-update-rooms` and navigate into the room. The losing client is not in the DB member array.
5. The losing client's socket has `sync.ID` set. It can receive room broadcasts if the server filters by `socket.sync.ID`, but it is not a member:
   - heads-up fails `You are either not in the room or the owner!`;
   - owner helper behavior depends on the role/owner: a non-member calling owner actions throws in `.find(...).role`;
   - leave filters nothing and may still clear `socket.sync`.
6. The room list shows only the winner.

Legacy outcome: no transaction/lock; concurrent membership updates can be lost.

Target check: CONC-01, CONC-02, CONC-03.

### 8.21 Owner changes series while a viewer is playing

Preconditions: owner and viewer on S1E5; owner selects a different series.

1. Owner emits `sync-selectSeries {ID:new}`.
2. Server updates `seriesID` but leaves `entityInfos` at S1E5 (old coordinates).
3. Viewers receive `sync-selectSeries` and load the new series, but their clear attempt rejects (not owner). Their old `currentSeries` is replaced, while `currentSeason/currentEpisode` still point at S1E5. `videoSrc` is recomputed against the new series; if S1E5 exists in the new series, the viewer may start playing the wrong entity; if not, `entityObject` is null and `videoSrc=''`.
4. Owner's `handleVideoChange(-1,-1,-1)` updates `entityInfos` to all `-1`; the server does **not** broadcast this clear.
5. Viewer remains on the old/local coordinates until the owner selects a new movie/episode, whose `sync-video-change` is broadcast.
6. The room detail has `seriesID=new` and `entityInfos` cleared; a fresh viewer who mounts in this window gets `undefined` coordinates and no player.

Legacy outcome: series switch is not atomic with entity clear; viewers can briefly or indefinitely show an inconsistent selection.

Target check: SEL-08, SEL-09, SEL-10.

### 8.22 Owner closes the tab without clicking Leave

1. Browser closes; Socket.IO sends a disconnect (if possible).
2. Server `disconnect` calls `leave()`.
3. If other members remain, the server removes the owner and promotes the first member if needed.
4. If no one remains, it deletes the room.
5. If the disconnect never reaches the server, the row remains stale and the owner socket may remain in `fetchSockets()` until Socket.IO's ping timeout; heads-up may select a dead socket and time out.

Legacy outcome: normal close triggers the same cleanup as explicit leave; abnormal close depends on transport timeouts.

Target check: LIFE-07, LIFE-08.

### 8.23 Viewer with no selected entity opens the room

Preconditions: room exists with `seriesID=''`, `entityInfos` NULL.

1. Viewer loads detail; `currentSeries` is loaded for `''` and ends up undefined.
2. `showVideo` is false because `currentSeries` is undefined.
3. The 800 ms timer calls `handleVideoChange(NaN, NaN, NaN, true, undefined, true)`:
   - `parseInt(String(undefined))` is `NaN`;
   - there is no `<video>` element (player not rendered), so the promise rejects at `!video`;
   - the rejection is caught and logged.
4. Heads-up still runs for a viewer: `GET /room/:id/headsup`; the owner may respond, but there is no player ref; `trigger` does nothing.
5. The room shows the participant card and leave/manage controls, but no content.

Legacy outcome: an unselected room is a valid waiting room; the restore/headsup code logs errors but does not crash the view.

Target check: SEL-11, HEAD-06.

---

## 9. Usage guide

This guide is for developers, operators, and end users of the legacy implementation. Commands and UI labels are taken from the source at `dec76454`.

### 9.1 Prerequisites

- Node.js and npm compatible with the two packages.
- A running MySQL-compatible database reachable with the credentials in the server `.env`.
- Redis if the rest of the legacy server is configured to use it (`USE_REDIS`); the sync feature itself does not use Redis.
- The server's media paths and series index must be populated; sync can only play content that the normal watch page can play.
- At least two accounts for a realistic owner/viewer test.
- The client build must point at the server with `VITE_API_ENDPOINT` or fall back to `http://localhost:3100`.

Server `.env` keys that matter for startup (from `.env.example`):

```dotenv
DB_HOST=
DB_USERNAME=cinema
DB_PASSWORD=
DB_DATABASE=cinema
PORT=3100
PUBLIC_API_ENDPOINT=http://public-api-endpoint.com
PUBLIC_API_AUTHTOKEN=AUTH_TOKEN
REGISTRATION_TOKEN=REGISTERTOKEN
```

### 9.2 Running the legacy stack

Server:

```bash
cd CineFinnServer-TS-Rewrite
npm install
cp .env.example .env      # fill in DB and paths
npm run dev               # nodemon src/index.ts
# or
npm start                 # ts-node src/index.ts
```

Client:

```bash
cd vite-ts-vue-client
npm install
VITE_API_ENDPOINT=http://localhost:3100 npm run dev
```

Production client build:

```bash
cd vite-ts-vue-client
VITE_API_ENDPOINT=https://your-api.example npm run build
npm run preview
```

The default server port is `3100` (`process.env.PORT || 3100`). The server mounts Socket.IO on the same HTTP server and applies CORS globally.

### 9.3 Enabling the Sync UI

Sync is beta-gated in the client:

1. Log in.
2. Open the settings drawer.
3. Enable **Enable Beta Features?** (`settings.enableBetaFeatures`).
4. Settings are persisted to the account through `updateSettings`; the value is also kept in the client settings cookie.
5. Navigate to **Sync** in the navigation bar.

If beta features are disabled, `/sync` renders `Work in Progress...` and hides the list/room. The REST and socket endpoints still work; the gate is cosmetic/client-side. A user can enable beta, open a room, then disable beta in another tab; the current socket/room state is not torn down by the flag change.

### 9.4 Creating a room

1. Open `/sync`.
2. In the **Open Your Own** card, click **Open**.
3. The client generates a random numeric code and emits `sync-create`.
4. On success it navigates to `/sync/<code>`.

Expected result:

- You are the sole **Owner**.
- The room card in the list shows the series title (blank until a series is selected), relative creation time, and one participant.
- The room view shows a Leave button, an Active Sync Session card with Manage, a series autocomplete, and no player until you select content.

Caveats:

- The code is random and not confirmed by the server before navigation. If create/detail requests race, you can be bounced back to the list or see a duplicate-join toast.
- The code space is `0..10000`; collisions are possible and the current duplicate check is broken. If a room with the same code already exists, you may not get the room you think you created.
- Room `0` is hidden from the list.
- There is no password, invite, capacity limit, or server-side code allocation.

### 9.5 Joining a room

From the list:

1. Click **Join** on a room card, or
2. Enter the code in the **Join a Room** form and submit.

From a direct link:

- Open `/sync/<code>` while logged in. The room view joins after loading the room list/detail.

Expected result:

- You become a **Viewer** (`role 0`).
- Your name appears in the participant list after the next `sync-update-rooms` refresh.
- The selected series/entity is loaded for you.
- The player is read-only: no local play/pause, timeline seek, or entity selection.

Caveats:

- Joining does not require an invitation; knowing the code is sufficient.
- The same account cannot be a member twice in the same room (membership is keyed by UUID). Opening a second tab produces `You are already in this room!`; the tab may still render and act as the existing role because `socket.sync` is set before the duplicate check.
- The client navigates after a successful detail fetch, before the server confirms the join. A rejected join can still leave you in the room UI.
- Joining a room while already in another room overwrites `socket.sync` without leaving the old room; stale membership can remain.

### 9.6 Selecting content (owner)

The owner controls the room's selection. All of these controls are hidden for viewers.

1. **Series**: type in the autocomplete at the top right. Select a title.
2. **Movie**: click a numbered movie button. Movie numbers are 1-based.
3. **Season**: click a season number. Selecting a season selects episode 1.
4. **Episode**: click an episode number in the episodes row.
5. **Language**: click a flag under the player. The flag list comes from the current entity's `langs`.
6. **Previous/Next**: use the buttons below the player or the `p`/`n` keys. This follows the normal watch-page switcher: movies wrap within the movie list; episodes wrap across seasons.

Behavior:

- Selecting a series alone does not clear the room's existing `entityInfos` on the server, and the clear is not broadcast. Viewers may continue on the old selection until you pick a new movie/episode.
- Clicking the currently selected movie or season **clears** the selection (`-1,-1,-1`).
- The selected language is hard-coded to `GerDub` unless you explicitly click a flag. If the entity lacks `GerDub`, the first available language is used locally; the room's stored `lang` can still be the requested one.
- The server does not validate that the series/movie/season/episode/language exists; a malformed client can store invalid coordinates.

### 9.7 Playback controls

Owner controls (the player is interactive):

| Input | Action |
|---|---|
| Click video / middle play button | Play or pause |
| `Space` or `K` | Play or pause |
| `F` | Fullscreen |
| `T` | Theater mode |
| `I` | Picture-in-picture / mini player |
| `M` | Mute |
| `↑` / `↓` | Volume ±0.1 |
| `←` / `J` | Skip −5 s |
| `→` / `L` | Skip +5 s |
| `,` | Skip −0.333 s |
| `.` | Skip +0.333 s |
| `N` / `+` | Next movie/episode |
| `P` / `-` | Previous movie/episode |
| `1`–`9`, `0` | Seek to 10%–90%/0% of duration |
| Double-tap left/right (touch) | Skip −5 s / +5 s |
| Intro/outro skip button | Jump to segment end + 2 s |

- Play/pause and skips are broadcast as absolute events.
- The owner is excluded from the action broadcast, so the local player is the source of truth.
- Each action is fire-and-forget. There is no sequence number, acknowledgement, retry, or periodic reconciliation.
- Buffering, speed changes, tab throttling, and network jitter cause viewers to drift until the next action.

Viewer controls:

- Volume, mute, fullscreen, theater, mini player, and speed work locally.
- Play/pause, timeline scrubbing, keyboard skips, prev/next, and selection are blocked locally.
- Speed changes are not synchronized; a viewer who changes speed will drift.
- The UI does not hide all owner-looking controls (for example Next Episode), but they reject locally with an unhandled promise for viewers.

### 9.8 Viewer synchronization on join

When a viewer enters a room with a selected entity:

1. The room selection is restored silently.
2. The player loads the stream.
3. After 800 ms the client requests `GET /room/<id>/headsup`.
4. The server asks the owner socket for `{currentTime, isPlaying}`.
5. The viewer seeks to that time and plays/pauses accordingly.

If the viewer stays at 0 or does not start:

- The owner may not be connected (server error `Owner connection currently not available!`).
- The owner may not have a player/selection (owner responds `0/false`, or the request times out).
- The owner may have just been promoted/demoted and its client `isOwner` disagrees with the DB, causing a 15-second timeout.
- Browser autoplay policy may block the programmatic `play()`.
- The video element may not be ready; currentTime assignment can throw.
- There is no retry or periodic re-sync; ask the owner to pause/play or seek to force an action event.

### 9.9 Managing participants and promotion

1. Click **Manage** on the Active Sync Session card.
2. The modal lists every member with `Owner` or `Viewer`.
3. If you are the owner, each viewer has a **Promote** button.
4. Clicking Promote immediately shows a success toast and emits `sync-promote`.

Effects:

- On success, the target becomes the only owner and everyone else (including you) becomes a viewer.
- There is no acceptance step. The target is promoted whether or not their client is connected.
- The old owner's player is not paused automatically; it keeps playing locally with controls disabled.
- The new owner does not receive the old owner's playback position automatically; the two players can diverge.
- The new owner may not have the `watchListChange` listener (it was registered only for owners at mount), so owner watch-history updates may not appear until the page is reloaded or a relevant action triggers a fetch.

If the target UUID is missing, the server emits an error but still rewrites all roles to viewer. The room is left with no owner. Use the operator command in §9.11 or re-create the room.

### 9.10 Leaving and closing

Explicit leave:

- Click **Leave Room**.
- Client emits `sync-leave`, clears local state, reloads the room list, navigates to `/sync/`.
- If you are the last member, the server deletes the room.
- If you are the owner and others remain, the first remaining member in array order becomes owner.

Closing the tab / losing connection:

- The server's Socket.IO `disconnect` handler runs the same leave cleanup.
- If the disconnect does not arrive (crash, hard network partition), the room row and members remain stale.
- On reconnect the client does not rejoin automatically. Reopen the room or reload the page; if the room was deleted, it will no longer be joinable.

### 9.11 Operator recovery and cleanup

CLI command (server stdin, registered by the command manager):

```text
sync set owner <RoomID> <UserUUID>
```

Example:

```text
sync set owner 4281 0b7f3c9e-...
```

Behavior:

- Parses the room ID with `parseInt`.
- Loads the room; missing → `Room with <RoomID> ID not found`.
- Finds the member UUID; missing → `User with <UserUUID> UUID not found in Room`.
- Sets the target to role 1 and all others to role 0.
- Persists members and broadcasts `sync-update-rooms`.

Use it when promotion left the room with no owner, or when a stale owner needs manual replacement. The command does not start/stop playback or notify the target directly; the target's client learns through the room refresh.

Useful SQL checks (adapt table/column names to your deployment):

```sql
-- Inspect rooms and parsed JSON as text
SELECT ID, seriesID, entityInfos, members, created_at
FROM sync_rooms
ORDER BY created_at DESC;

-- Find duplicate room codes
SELECT ID, COUNT(*) AS n
FROM sync_rooms
GROUP BY ID
HAVING n > 1;

-- Delete one specific room
DELETE FROM sync_rooms WHERE ID = '4281';

-- Delete all duplicate rows except the newest for a code (review before running)
DELETE r1 FROM sync_rooms r1
JOIN sync_rooms r2
  ON r1.ID = r2.ID AND r1.created_at < r2.created_at;
```

Deleting a row does not clear connected sockets' `socket.sync`; those sockets will fail the next room lookup and should disconnect/reconnect or leave. There is no transaction around operator cleanup.

### 9.12 REST and socket usage examples

All REST calls need an auth token. The legacy helper accepts it in the `auth-token` header or query string.

```bash
TOKEN='...'
BASE='http://localhost:3100'

# List visible rooms (entityInfos omitted)
curl -s -H "auth-token: $TOKEN" "$BASE/room"

# Full room detail
curl -s -H "auth-token: $TOKEN" "$BASE/room/4281"

# Viewer heads-up (must be a role-0 member; can take 15 s)
curl -s -H "auth-token: $TOKEN" "$BASE/room/4281/headsup"
```

Minimal socket client:

```ts
import { io } from 'socket.io-client';

const socket = io('http://localhost:3100', {
    autoConnect: false,
    auth: { type: 'client', token: '<auth-token>' },
});

socket.on('connect', () => {
    socket.emit('sync-join', { ID: '4281' });
});

socket.on('sync-message', (msg) => console.log(msg.type, msg.message));
socket.on('sync-update-rooms', () => console.log('room list changed'));
socket.on('sync-video-change', (change) => console.log('selection', change));
socket.on('sync-video-action', (action) => console.log('playback', action));

socket.connect();
```

There are no acknowledgements for any legacy sync event. To know whether a create/join succeeded, observe `sync-message`, the room list refresh, and the HTTP detail endpoint.

### 9.13 End-user limitations and expectations

- Anyone with the code and an account can join; there are no private rooms.
- Room codes are short and guessable; there is no rate limit or join approval.
- No chat, reactions, invitations, or password.
- No server-side playback clock; the owner's browser is the clock.
- No automatic recovery after owner disconnect/reconnect; the room can become ownerless or stale.
- No watch-progress persistence in the sync room because `timeUpdate` uses `route.query.id`, which is absent on `/sync/:key`.
- No validation that the room's stored series/entity still exists; deleted/moved media yields an empty player.
- No capacity limit; every member is stored in one JSON array and every update rewrites the whole array.
- Room list exposes member UUIDs and usernames to every authenticated user.

### 9.14 Troubleshooting

| Symptom | Likely cause | Action |
|---|---|---|
| `/sync` shows "Work in Progress..." | `enableBetaFeatures` false | Enable beta in settings; reload if needed. |
| Create bounces back to list | Socket create vs REST detail race; detail 500 | Retry; check server logs/DB; join from the refreshed list. |
| Room not in list but direct URL works | ID `0`, non-numeric ID, or list filter | Use a normal numeric code; fix/delete the row. |
| "The Room ID does not exist!" on owner actions | Socket reconnected and has no `socket.sync`; or room deleted | Rejoin/reload the room. |
| "You are already in this room!" | Same account already a member; second tab | Use one tab or a different account. |
| Viewer stuck at 0 | Owner disconnected, owner client not `isOwner`, heads-up timeout, or player not ready | Check owner tab; pause/play/seek to force an action; rejoin. |
| No owner after promotion | Target UUID missing; server bug continued after error | Use `sync set owner`; promote a valid connected member. |
| Owner controls visible but do nothing | `isOwner` true locally, socket not in room, server rejects | Reload/rejoin. |
| Player empty after series change | `entityInfos` not cleared/broadcast; viewer old coordinates | Owner selects an episode/movie; reload viewer. |
| Language shows but audio is different | Requested language absent; `videoSrc` falls back to first language | Choose an existing flag; verify entity languages. |
| Error toast title is `undefined` | Production Express error body lacks `error.message` | Inspect status/body in devtools; preserve dev shape or fix client. |
| Progress not saved from sync room | `route.query.id` missing | Known defect; use normal watch page or fix client. |
| Duplicate room cards | Duplicate rows from broken create uniqueness | Deduplicate DB, add unique constraint in the port. |
| Stale room after server restart | Rooms persist; no startup cleanup | Delete rows / have members rejoin and leave. |

---

## 10. Acceptance test matrix

Use this matrix to verify the legacy implementation and then the port. Each test names the observable contract, not the internal implementation.

### 10.1 Test fixtures

Recommended fixture:

- Accounts: `owner` (User A), `viewer` (User B), `viewer2` (User C), `outsider` (User D).
- Series: one series with at least two movies and two seasons, each with at least two episodes and at least two languages if possible.
- Room codes: `1001` (normal), `0` (hidden/filter edge), `1002` (duplicate test), `9999` (general).
- Two browsers or one normal + one private window per account. Use separate accounts for multi-tab tests; the same account is rejected by UUID.
- Enable beta features for A/B/C.
- Keep the browser devtools console and network/socket frames open; the legacy client logs many sync events.

Automated coverage should at minimum exercise the server REST/socket contract and the store/SSR mapping; the player and heads-up are easiest to verify with two real browsers.

### 10.2 Authentication and socket

| ID | Test | Steps | Legacy expected | Target expected / note |
|---|---|---|---|---|
| AUTH-01 | REST requires auth | `GET /room`, `/room/1001`, `/room/1001/headsup` without token | `401` from auth helper | Same; use `authMiddleware`/`authFullMiddleware`. |
| AUTH-02 | Socket rejects bad token | Connect with `{type:'client',token:'bad'}` | `connect_error: Authentication error` | Same; target throws `Unauthorized`/`Authentication error`. |
| AUTH-03 | Socket accepts valid token | Connect with a valid token | Connection established; user cached in `socket.auth.user` | `socket.data.auth.user` in target. |
| AUTH-04 | Logout disconnects | Log out while in a room | Socket disconnects; server leave cleanup runs | Same; ensure sync cleanup is on `disconnect`. |
| AUTH-05 | Expired token | Invalidate token, call `/auth/info`/`/room` | Client clears cookie and redirects to login; REST 401 | Same; target error shape may differ. |
| SOCK-01 | Handler registration | Connect as `scraper`/`subsystem`/`rmvcEmitter` and emit `sync-create` | No sync handler runs; no room created | Target: only `type==='client'` initializes sync. |
| SOCK-02 | Create message | Owner creates room | Sender gets `sync-message {type:'success',message:'Room with ID <ID> successfully created!'}` | Preserve exact string if parity. |
| SOCK-03 | Join broadcast | Viewer joins | All client sockets get `sync-update-rooms` | Same; or targeted invalidation with equivalent UI. |
| SOCK-04 | Event payload types | Send numeric ID, string action time, missing fields | Mostly accepted due loose JS; some paths throw | Target should validate and return a `sync-message` error rather than crash. |
| SOCK-05 | Disconnect cleanup | Close owner tab | Owner removed; promotion/delete as applicable | Same. |

### 10.3 Create and room list

| ID | Test | Steps | Legacy expected | Target expected / note |
|---|---|---|---|---|
| CREATE-01 | Happy create | A opens room | Row created; A is owner; A navigates to `/sync/<code>` | Same, preferably with create ack and no REST race. |
| CREATE-02 | Row shape | Inspect DB after create | `seriesID=''`, `entityInfos` NULL, `members=[A(role 1)]`, `created_at` ms | Target: `code`, `series_UUID=''`, `watchableEntity_UUID=''`, members, timestamps. |
| CREATE-03 | Duplicate create | Existing room `1002`; custom client creates `1002` | Legacy inserts duplicate; **intended** error `The Room ID is already occupied, please try again!` | Target: exact error, no insert; unique constraint. |
| CREATE-04 | Create/list race | Delay DB insert; create room | Client may bounce to `/sync`, error toast, or duplicate-join toast | Target: ack after persist; no race. |
| CREATE-05 | Unique code | Two concurrent creates same code | Both can insert | Target: one succeeds, one receives duplicate error. |
| CREATE-06 | Malformed create | `sync-create` with no payload/ID | Can throw in logging/DB; connection may survive | Target: error message, no state change, no crash. |
| LIST-01 | List projection | `GET /room` | 200 array; `entityInfos` absent; members parsed | Same DTO contract. |
| LIST-02 | Hidden IDs | Room `0` and `abc` exist | `0` hidden; `abc` hidden; `12abc` passes `parseInt>0` and is visible | Preserve or intentionally change; document. |
| LIST-03 | Member exposure | Any authenticated user lists rooms | Sees UUIDs/usernames of all members | Same unless deliberately redacted. |
| LIST-04 | Empty list | No rooms | `[]` 200 | Same. |
| LIST-05 | Corrupt members JSON | Corrupt a row, list rooms | 500/whole request fails | Target: isolate/skip or 500; document. |
| DETAIL-01 | Detail | `GET /room/1001` | Full parsed room including `entityInfos` | Same DTO. |
| DETAIL-02 | Missing room | `GET /room/9998` | 500 `Room not found!` | Target: decide 404 vs 500; keep body `message`. |
| DETAIL-03 | Partial numeric | `GET /room/1001abc` | Parses `1001`, returns that room | Target: strict code lookup recommended. |
| DETAIL-04 | Invalid ID | `GET /room/abc` | 500 `Room not found!` | Target: 404/400 with message. |
| DETAIL-05 | Corrupt entityInfos | Corrupt JSON | 500/parse throw | Target: validate; error. |

### 10.4 Join and deep links

| ID | Test | Steps | Legacy expected | Target expected / note |
|---|---|---|---|---|
| JOIN-01 | Join as viewer | B joins `1001` | Member appended role 0; broadcast; B sees room | Same. |
| JOIN-02 | Duplicate join | B joins again | Error `You are already in this room!`; member list unchanged | Target: clear `socket.data.sync` on rejection, no broken state. |
| JOIN-03 | Missing room | B joins `9998` | Error `The Room ID does not exist!`; socket.sync remains set (legacy bug) | Target: clear room state. |
| JOIN-04 | Same account second tab | A opens `/sync/1001` in tab 2 | Duplicate error; tab 2 still has socket.sync and can act as owner | Target: decide one socket per account or per uniqueID; document. |
| JOIN-05 | Join while in another room | B in `1001` directly joins `1003` | socket.sync overwritten; stale membership in `1001` | Target: leave old room first or reject. |
| JOIN-06 | Empty code | Submit empty join form | May GET `/room/` then emit `sync-join {ID:''}` | Target: validate before network. |
| DEEP-01 | Direct deep link | Fresh tab `/sync/1001` | Loads list, detail, joins, renders | SSR fetch initial room, client join after hydration. |
| DEEP-02 | Deep link missing | `/sync/9998` | Error toast, redirect `/sync` | Target: SSR 404 page or toast+redirect; document. |
| DEEP-03 | Deep link room 0 | `/sync/0` | Detail may load but store cannot insert it; UI broken | Target: either expose 0 or reject at creation. |
| DEEP-04 | Stale store route change | In room A, direct navigate `/sync/B` | Component may keep A because `currentRoom` exists | Target: watch route code and switch rooms. |

### 10.5 Selection

| ID | Test | Steps | Legacy expected | Target expected / note |
|---|---|---|---|---|
| SEL-01 | Select series | Owner picks series | `seriesID` persisted; same-room viewers receive `sync-selectSeries`; all others get room update | Same, with series UUID. |
| SEL-02 | Select movie | Owner clicks movie 2 | `{season:-1,episode:-1,movie:2}` persisted/broadcast; owners/viewers switch | Same; target may broadcast `watchableEntityUUID` too. |
| SEL-03 | Select season | Owner clicks season 2 | `{season:2,episode:1,movie:-1}` persisted/broadcast | Same; validate episode exists? |
| SEL-04 | Select episode | Owner clicks episode 7 | `{season:current,episode:7,movie:-1}` persisted/broadcast | Same. |
| SEL-05 | Clear selection | Owner clicks selected movie/season | `entityInfos=-1,-1,-1` persisted; **not** broadcast; sender local clears | Target: consider broadcasting clear; document deviation. |
| SEL-06 | Language change | Owner clicks another flag | Same coordinates + `langchange:true` + lang; broadcast; position preserved | Same. |
| SEL-07 | Missing language | Request language absent on entity | Local `videoSrc` falls back to first language; room lang may disagree | Target: validate and store real language. |
| SEL-08 | Series switch with old entity | Owner switches series | `seriesID` updates, `entityInfos` remains old until clear; viewers keep old coordinates | Target: atomically clear entity on series change. |
| SEL-09 | Clear not broadcast | Owner clears selection | Viewers remain on old video | Target: broadcast clear or send explicit selection reset. |
| SEL-10 | Fresh viewer in inconsistent room | `seriesID=new`, `entityInfos` old | Fresh viewer loads new series with old coordinates; may be empty/wrong | Target: normalize room DTO. |
| SEL-11 | No selection | Room has no series/entity | Owner sees empty room; restore/headsup logs but no crash | Same waiting-room behavior. |
| SEL-12 | Invalid IDs | Custom client sets arbitrary series/entity | Server accepts and persists | Target: validate existence; error message. |

### 10.6 Playback actions

| ID | Test | Steps | Legacy expected | Target expected / note |
|---|---|---|---|---|
| ACT-01 | Play | Owner plays | `sync-playback {value:true,time}` to same-room viewers except sender | Same. |
| ACT-02 | Pause | Owner pauses | `sync-playback {value:false,time}` | Same. |
| ACT-03 | Keyboard skip | Owner presses right arrow | `sync-skip {value:current+5}` | Same. |
| ACT-04 | Timeline seek | Owner drags timeline | Owner emits `sync-skip` (not `sync-skipTimeline`) with absolute target | Decide: fix to `sync-skipTimeline` or preserve. |
| ACT-05 | Intro/outro | Owner clicks skip segment | `sync-skip` with segment end+2 | Same. |
| ACT-06 | Viewer local controls | Viewer clicks play/timeline | No local change, no wire event | Same. |
| ACT-07 | Viewer speed | Viewer changes speed | Local speed changes; drift; no sync event | Same; document. |
| ACT-08 | Non-owner action | Custom viewer emits `sync-video-action` | Server owner check rejects; no broadcast | Same. |
| ACT-09 | Non-member action | Outsider emits action with `socket.sync` set | Owner helper may throw (non-member) | Target: clean error. |
| ACT-10 | No persistence | Inspect DB after actions | No playback position stored in room | Same; position only in heads-up response. |
| ACT-11 | Action loss | Disable network briefly | Actions lost; no retry/reconciliation | Same unless deliberately improved. |
| ACT-12 | Echo suppression | Owner receives own action? | Server excludes sender; local only | Same. |

### 10.7 Heads-up

| ID | Test | Steps | Legacy expected | Target expected / note |
|---|---|---|---|---|
| HEAD-01 | Viewer heads-up | B joins while A playing | Server asks owner socket; B receives 200 `{currentTime,isPlaying}` within 15 s; seeks | Same, ideally with correlation/ack. |
| HEAD-02 | No owner socket | Owner tab closed but row persists | 500 `Owner connection currently not available!` | Same message or JSON error. |
| HEAD-03 | Owner timeout | Owner connected but client ignores request | 15 s then 500 `No response from rooms owner!` | Same; correlate requests. |
| HEAD-04 | Requester is owner | Owner calls headsup | 500 `You are either not in the room or the owner!` | Same. |
| HEAD-05 | Requester not member | Outsider calls headsup | Same error | Same. |
| HEAD-06 | Concurrent requests | Two viewers call headsup simultaneously | First response removes listeners; second can time out | Target: use ack IDs or a per-request map. |
| HEAD-07 | No player | Owner in room without video | Owner responds `{currentTime:0,isPlaying:false}` if listener exists; viewer no-op/throw | Target: explicit unavailable response. |
| HEAD-08 | Autoplay | Viewer receives play trigger without gesture | Browser may block `play()`; no catch | Target: surface "click to sync" or handle rejection; document. |

### 10.8 Promotion and ownership

| ID | Test | Steps | Legacy expected | Target expected / note |
|---|---|---|---|---|
| PROM-01 | Valid promote | A promotes B | B role 1, all others 0; broadcast; UI flips | Same. |
| PROM-02 | Missing target | A promotes unknown UUID | Error emitted, then roles all 0; no owner | Target: return after error; no owner loss. |
| PROM-03 | Non-owner promote | B emits promote | Silently ignored (or throws if non-member) | Target: error/no-op consistently. |
| PROM-04 | Promote self | A promotes A | A remains role 1, others 0; no visible change | Same. |
| PROM-05 | Ownerless recovery | Room has no role 1 | CLI `sync set owner <room> <uuid>` restores | Same; target admin endpoint/command. |
| PROM-06 | Promote disconnected viewer | A promotes B while B offline | B role 1 in DB; no live socket | Target: decide whether to allow; parity allows. |
| PROM-07 | New owner listener | B promoted after mount | B canPlay true; no `watchListChange` listener | Target: subscribe dynamically on ownership change. |

### 10.9 Leave, delete, lifecycle

| ID | Test | Steps | Legacy expected | Target expected / note |
|---|---|---|---|---|
| LEAVE-01 | Owner leaves with others | `[A1,B0,C0]`, A leaves | B becomes owner; broadcast | Same `members[0]`. |
| LEAVE-02 | Last member | `[A1]`, A leaves/disconnects | Row deleted; broadcast | Same. |
| LEAVE-03 | Wrong ID | A emits leave with different ID | Error `You tried to leave a room that your ID is not enlisted in`; no change | Same strict comparison. |
| LEAVE-04 | Viewer leaves | B leaves | B removed; A remains owner | Same. |
| LEAVE-05 | Duplicate rows | Two rows same code, last member leaves | `DELETE WHERE ID` may remove all rows | Target: unique code makes this moot. |
| LEAVE-06 | Disconnect | Tab closes | Same cleanup as leave | Same. |
| LEAVE-07 | Missing room on leave | Row deleted externally, then leave | Error `The Room ID does not exist!`; socket.sync remains set | Target: clear socket state. |
| LEAVE-08 | No socket room | Disconnect without sync | No room operation | Same. |
| LIFE-01 | Server restart | Restart with occupied room | Rows persist; no sockets; stale members | Same persistence; consider startup cleanup. |
| LIFE-02 | Reconnect no rejoin | Drop/restore owner socket | Owner no longer in room; no automatic join | Target: decide rejoin; if fixed, document deviation. |
| LIFE-03 | Stale UI after reconnect | Observe owner UI after reconnect | Still shows room/owner; actions fail | Target: connection state + rejoin or reset. |
| LIFE-04 | Viewer disconnect | Viewer drops | Member removed; owner sees count drop | Same. |
| LIFE-05 | Crash without disconnect | Kill server | Rows stay; clients reconnect stale | Same; cleanup policy. |
| LIFE-06 | Empty room cleanup | Last member leaves | Deleted | Same. |
| LIFE-07 | Abnormal browser close | Kill network | Depends on ping timeout; may stay stale | Same. |
| LIFE-08 | Logout | Owner logs out | Disconnect cleanup runs | Same. |

### 10.10 Authorization and concurrency

| ID | Test | Steps | Legacy expected | Target expected / note |
|---|---|---|---|---|
| AUTHZ-01 | Viewer selection | Viewer emits `sync-selectSeries` | Owner check false; silent | Same; optional error. |
| AUTHZ-02 | Viewer video change | Viewer emits `sync-video-change` | Owner check false; silent | Same. |
| AUTHZ-03 | Non-member owner event | Outsider with `socket.sync` set emits selection | `.find(...).role` throws; no clean error | Target: explicit error/no-op. |
| AUTHZ-04 | Two owner sockets | Same account two tabs | Both can emit owner actions; server sees role 1 | Target: decide; if preserving, test. |
| AUTHZ-05 | Room code guess | Outsider joins known code | Accepted as viewer | Same; no passwords. |
| CONC-01 | Simultaneous joins | B and C join together | One membership can be lost (last write wins) | Target: transaction/row lock or atomic JSON update. |
| CONC-02 | Promote vs leave | A promotes B while B leaves | Stale members can be written | Target: transaction. |
| CONC-03 | Simultaneous changes | Owner and second owner change | Last write wins; broadcasts may interleave | Target: sequence/version if changed. |
| CONC-04 | Duplicate create | Two creates same code | Both insert | Target: unique constraint. |

### 10.11 Client UI and defects

| ID | Test | Steps | Legacy expected | Target expected / note |
|---|---|---|---|---|
| UI-01 | Beta gate | Disable beta on `/sync` | WIP message; child hidden; listeners still active | Target: route middleware or explicit gate. |
| UI-02 | Loading | Slow list/detail | Shared spinner; possible flicker due shared `loading` | Target: separate list/detail loading. |
| UI-03 | Room card | List room | Title from index; relative time updates every 5 s; member count | Target: SSR-friendly relative time/hydration. |
| UI-04 | Manage modal | Open modal | Member table and promote buttons | Same. |
| UI-05 | Toast | Trigger success/error | Top-end toast, 3 s | Same. |
| UI-06 | Owner controls | Owner clicks selection | Local + wire updates within ~300 ms | Same. |
| UI-07 | Viewer controls | Viewer clicks blocked controls | No-op or rejected promise | Target: hide/disable with feedback. |
| UI-08 | Unmount cleanup | Navigate away | Off four events; leave room; timers/listeners leak | Target: remove all specific handlers and timers. |
| UI-09 | Route reuse | Change `:key` without remount | Component may keep old room | Target: key room view by code or watch code. |
| UI-10 | Time update | Watch progress in room | Not persisted due `route.query.id` | Target: pass watchable UUID; deliberate fix. |
| UI-11 | `watchListChange` leak | Owner leaves room | Listener remains; can fire in other rooms | Target: scoped listener + off. |
| UI-12 | Heads-up timer | Leave before 800 ms | Timer runs; may throw on `currentRoom.ID` | Target: cancel on unmount. |
| UI-13 | Production errors | Force 500 | Toast title `undefined` | Target: standardized JSON error. |

### 10.12 Target-specific SSR/port tests

| ID | Test | Steps | Expected |
|---|---|---|---|
| TGT-01 | SSR room list | Request `/sync` with auth cookie, JS disabled | Server-rendered list/detail shell with authenticated data; no socket connection. |
| TGT-02 | SSR room detail | Request `/sync/1001` | Room metadata/members/series shell rendered; player client-only. |
| TGT-03 | Hydration | Load SSR page with JS | No hydration mismatch; socket join once after mount; no duplicate join. |
| TGT-04 | Socket client-only | Check server logs during SSR | No Socket.IO client connection from server process. |
| TGT-05 | Auth propagation | SSR `$fetch` | `auth-token` from cookie sent to API; 401 redirects to login. |
| TGT-06 | Video source | Select entity | `videoSrc` uses `/video/<watchableEntityUUID>?auth-token=...`; no legacy coordinate URL. |
| TGT-07 | Time updates | Play in room | `updateTime {watchableUUID,time}` persists history; no `route.query.id` bug. |
| TGT-08 | Error JSON | Force 404/500 | Client reads a single documented `message`/`error.message` shape; toast is meaningful. |
| TGT-09 | Unique code | Concurrent create | Exactly one room per code; duplicate gets exact message. |
| TGT-10 | DTO mapping | Inspect REST/room store | `ID/code`, `seriesUUID`, `entityInfos`, `members[].name|username`, `created_at` consistent. |
| TGT-11 | Reconnect | Drop socket in room | Either automatic rejoin (documented) or clear UI reset; no silent stale owner. |
| TGT-12 | Route change | Navigate A→B | Old room left; B joined; no cross-room state. |
| TGT-13 | Listener cleanup | Leave sync page | No sync listeners remain; no room updates after unmount. |
| TGT-14 | SSR store serialization | Inspect payload | Only serializable room data in Pinia; no Socket instance/functions. |

### 10.13 Cross-cutting acceptance IDs

These IDs are referenced by the scenarios in §8 and cover behavior that spans several feature areas.

| ID | Test | Steps | Legacy expected | Target expected / note |
|---|---|---|---|---|
| ERR-01 | Stable error body | Force a missing room, invalid code, and heads-up timeout; inspect body/status | Generic `500`; production body has no `error.message` | One JSON envelope with `message` + `error.message`, meaningful status; client toast is readable. |
| OPS-01 | Restart/stale-room operations | Restart the server with a persisted room, then use the owner-reset recovery path | Rows and members persist with no live sockets; CLI can reset owner | Document startup cleanup/recovery policy; admin reset works and broadcasts an update. |
| DB-01 | Unique code invariant | Insert/inspect concurrent rooms with the same code | Duplicate rows allowed | Exactly one row per normalized code; duplicate create returns the historical error. |
| DB-02 | Native JSON/timestamps | Inspect a created row and read it back through the API | `members`/`entityInfos` are JSON text; `created_at` is ms | `members`/`entityInfos` are native JSON; DTO `created_at` is numeric ms; no double encoding. |
| ID-01 | Room code `0` | Create/list/detail/join `0` | Create/join work; list hides it | Listed and joinable, or rejected at create; no invisibly valid room. |
| ID-02 | Non-numeric code | Create/join/list `abc` and `""` | Socket accepts arbitrary strings; REST hides non-positive/NaN | Rejected with a defined error; no hidden/invalid row. |
| ID-03 | Partial numeric code | `GET /room/12abc` and join `12abc` | `parseInt` resolves room `12` | Rejected; never resolves a different room. |

---

## 11. Known defects and parity quirks

This section is deliberately blunt. The legacy feature works for the happy path, but several behaviors are regressions or unsafe shortcuts. Port them only when strict bug-for-bug compatibility is a requirement. Each row names a deliberate fix option; none of these fixes adds a new product feature.

### 11.1 Server: room creation and identity

| ID | Severity | Implemented behavior | Impact | Parity guidance |
|---|---|---|---|---|
| S-01 | Critical | `sync-create` calls `getSyncRoom(obj.ID)` without `await`; the returned Promise is truthy, so `if (!room)` is never true. | Duplicate room codes are created instead of rejected. | Fix with `await` + unique constraint. This is the intended historical behavior, not a feature change. |
| S-02 | Critical | `sync_rooms.ID` has no primary key or unique index. | Duplicate rows; arbitrary detail; update/delete can affect multiple rows. | Add a unique code column/index in the target schema. |
| S-03 | High | `socket.sync = obj` is assigned before validation in create/join. | Failed create/join leaves the socket "in" a room it is not a member of; owner checks can throw or act on stale identity. | Assign only after successful validation/persist; clear on failure. |
| S-04 | High | `getRoomCheckIfExists(roomID, socket)` ignores `roomID` and looks up `socket.sync?.ID`. | All callers depend on hidden ordering; a mismatched ID argument has no effect. | Use the explicit `roomID`/code argument and pass it consistently. |
| S-05 | High | `getRoomCheckIfExistsAndOwner` does `room.members.find(...).role` without optional chaining. | A non-member socket with `socket.sync` set throws a `TypeError` instead of a clean error. | Check membership first; emit a defined error or no-op. |
| S-06 | Critical | Room codes are generated client-side and accepted without validation. | Malicious/custom clients can use arbitrary strings, duplicate codes, or hidden IDs. | Validate format/range and reserve codes server-side or with a unique constraint. |
| S-07 | Medium | The same account is keyed by UUID, so one account cannot be a member twice. | Multi-tab is unsupported; second tab is rejected but `socket.sync` is still set. | Preserve account dedupe or move membership to `uniqueID`; decide explicitly. |
| S-08 | Medium | `sync-create` has no acknowledgement and no returned room object. | Clients must poll REST and race the insert. | Add an ack or make create REST-based; document protocol change. |
| S-09 | Low | `sync-create` accepts missing/undefined `ID` and uses it in logging/DB. | Can throw or insert an invalid row. | Validate payload before state changes. |
| S-10 | Medium | Room `ID='0'` is valid to create/join but filtered from the list. | Invisible room; client store cannot represent it. | Reject 0 at create/join or stop filtering it. |
| S-11 | Low | `/room/:id` uses `parseInt`; `12abc` becomes 12. | Partial IDs can address a different room. | Use strict code parsing/lookup. |
| S-12 | Low | Room code generation is `Math.round(Math.random()*10000)`, so 0 and 10000 are half as likely. | Minor bias; not a correctness issue alone. | Prefer `crypto.randomInt` or server allocation. |

### 11.2 Server: selection and playback

| ID | Severity | Implemented behavior | Impact | Parity guidance |
|---|---|---|---|---|
| S-13 | High | `sync-selectSeries` updates only `seriesID`; it does not clear `entityInfos` or broadcast a clear. | Room can hold a new series with old coordinates; viewers can stay on the old video. | Clear entity atomically on series change and broadcast a defined reset. |
| S-14 | Medium | `sync-video-change` with all coordinates `-1` and `langchange=false` persists but returns before broadcasting. | Viewers are never told the owner cleared the selection. | Broadcast the clear or add a distinct `sync-selection-cleared` event. |
| S-15 | High | No validation that `seriesID`, movie/season/episode, or language exists. | Broken player, invalid `videoSrc`, mismatched language. | Resolve against target tables and reject invalid selections. |
| S-16 | High | `sync-video-action` accepts arbitrary `action`, `value`, `time` without validation. | Custom clients can send malformed events; viewers may throw in `trigger`. | Validate action union and numeric/boolean payloads. |
| S-17 | Medium | `deepSkipTimeline` emits `sync-skip`, not `sync-skipTimeline`. | Server/viewer cannot distinguish timeline seek; the `sync-skipTimeline` client branch is dead for legacy senders. | Fix sender or treat both as equivalent; document wire contract. |
| S-18 | Medium | Playback relay is fire-and-forget; no sequence, ack, retry, or clock. | Dropped/reordered actions cause drift; no recovery until next action. | Preserve for parity; optionally add sequence/drift correction as a new feature. |
| S-19 | Medium | `sync-video-action`'s filter checks `s.sync && s.sync.ID == ...` while other filters use `s.sync?.ID`. | Inconsistent handling of remote sockets, especially across adapters. | Normalize room membership/broadcast targeting. |
| S-20 | Low | Playback position is not persisted in the room; heads-up is the only snapshot. | Late joiners depend on a live owner response; no durability. | Preserve unless adding a server clock (new feature). |
| S-21 | Low | `sync-selectSeries`'s room-update broadcast goes to all clients, not just the room. | Extra REST refreshes and information exposure. | Target room-scoped invalidation if changing behavior. |

### 11.3 Server: promotion, leave, ownership

| ID | Severity | Implemented behavior | Impact | Parity guidance |
|---|---|---|---|---|
| S-22 | Critical | `sync-promote` emits an error if the target is missing but does not return; it then sets everyone else to 0. | Room can be left with no owner and no one able to promote/select. | Return immediately on missing target; keep one owner invariant. |
| S-23 | Medium | Room updates rewrite the entire members JSON array with no transaction/lock. | Concurrent join/leave/promote loses updates or resurrects stale members. | Use a transaction/row lock or atomic JSON update. |
| S-24 | Medium | `sync-join` overwrites `socket.sync` without leaving the previous room. | User can remain a stale member of room A while being active in room B. | Leave old room before joining; reject if already in another room. |
| S-25 | Medium | `leave()` returns before clearing `socket.sync` when the room lookup fails. | Stale socket state; repeated errors; owner checks can throw. | Clear state on every failure path after deciding the room is gone. |
| S-26 | Medium | Owner leave promotes `members[0]` by array order, not seniority/acceptance. | Arbitrary ownership changes; target may be offline. | Preserve if parity; otherwise define election rules (new behavior). |
| S-27 | Low | Multiple role-1 members are not corrected when present. | Multi-owner corruption persists until a promote/CLI. | Enforce single owner on write. |
| S-28 | Medium | `sync-leave` requires strict `obj.ID === socket.sync.ID`, while room broadcasts use loose `==`. | Mixed string/number clients can join/broadcast but fail leave. | Normalize IDs to strings at the boundary. |
| S-29 | Low | Leave error string says "your ID is not enlisted in"; grammar is legacy. | Cosmetic. | Preserve exact string only for strict parity. |
| S-30 | Low | Promote emits no success message; the client shows its own toast immediately. | Client confirms before server result; failure produces a success toast followed by an error. | Add ack/result or wait for room update before toast. |
| S-31 | Low | `sync-update-rooms` is sent to every connected client on every membership change. | O(N) broadcasts and REST refreshes; privacy exposure. | Scope to room or keep parity. |

### 11.4 Server: persistence, REST, and errors

| ID | Severity | Implemented behavior | Impact | Parity guidance |
|---|---|---|---|---|
| S-32 | High | Rooms persist across server restarts with members and no live sockets. | Stale rooms, fake participant counts, no owner connection. | Decide startup cleanup or lazy validation; do not silently trust members. |
| S-33 | Medium | Room rows are deleted only by the last-member leave/disconnect. | Crashes/network partitions leave stale rows indefinitely. | Add a cleanup policy (new operational behavior) if desired. |
| S-34 | Medium | No foreign keys/cascades to accounts or series. | Deleted media/accounts leave broken rooms. | Validate on read/selection; optional FKs. |
| S-35 | Medium | `roomToFullObject` uses `JSON.parse` without try/catch. | One corrupt row breaks `/room` (whole endpoint) or detail; socket paths throw. | Validate/parse safely; decide skip/log/500. |
| S-36 | Low | `fullObjectToDatabase` can write `entityInfos: undefined`. | DB layer may store NULL or reject; create shape varies. | Explicitly store `null`/JSON. |
| S-37 | Low | `GET /room` deletes `entityInfos` from parsed DTOs, not DB. | Safe for DB but easy to mutate caches if reused. | Build a list DTO explicitly. |
| S-38 | Medium | Missing room on REST returns generic 500 `Room not found!`, not 404. | Semantically wrong status; client/proxy behavior. | Use 404 with a stable JSON body; document deviation. |
| S-39 | Medium | Production Express error body drops `error.message`; client reads `error.message`. | Toasts show `undefined`; users see no useful error. | Standardize error shape and update client. |
| S-40 | Low | Room list has no pagination/sorting; exposes all member UUIDs/usernames. | Scale/privacy issue but matches current product. | Preserve or introduce privacy as a separate feature. |
| S-41 | Low | `getSyncRoom` rejects `-1`/`NaN` but accepts `0` and empty string coercion (`isNaN('')` is false). | Hidden/invalid IDs behave inconsistently. | Strict validation. |
| S-42 | Low | `created_at` is treated as numeric ms but schema/timestamps are library-managed. | Potential type/precision differences across DB drivers. | Define BIGINT ms explicitly in target. |

### 11.5 Server: heads-up

| ID | Severity | Implemented behavior | Impact | Parity guidance |
|---|---|---|---|---|
| S-43 | High | Heads-up has no request correlation and calls `removeAllListeners('sync-video-info')` on the remote socket. | Concurrent requests can steal each other's response/time out; unrelated listeners are removed. | Use Socket.IO ack with timeout or a request-ID map. |
| S-44 | Medium | Heads-up selects the first connected socket whose `socket.sync.ID` matches and whose auth user has role 1. | Stale/duplicate sockets or multiple owners yield nondeterministic results. | Select deterministically and validate membership; one owner. |
| S-45 | Medium | Heads-up requires role exactly `0`; an owner/outsider gets `You are either not in the room or the owner!`. | Owners cannot probe; error shape conflates two cases. | Preserve for parity or split errors. |
| S-46 | Medium | Heads-up can hold an HTTP request for 15 s with no rate limit. | Resource exhaustion; duplicate requests amplify. | Add ack/timeout and per-user limits (operational). |
| S-47 | Low | Owner client ignores the request if local `isOwner` is false, while the server selects by DB role. | Promotion/demotion races cause timeouts. | Reconcile roles before requesting or respond based on server-provided role. |
| S-48 | Low | Owner response uses `videoData` snapshot that may be stale/zero if no player exists. | Viewer seeks to 0 or wrong state. | Return explicit unavailable when no player/selection. |

### 11.6 Server: logging and security

| ID | Severity | Implemented behavior | Impact | Parity guidance |
|---|---|---|---|---|
| S-49 | High | Heads-up logs `socket.auth` including the auth token. | Credentials in logs. | Remove token logging in the port. |
| S-50 | Medium | Any authenticated user can list all rooms and member identities; room codes are short. | Enumeration/guessing; privacy. | Preserve only if product requires public rooms; consider rate limits (operational). |
| S-51 | Medium | No per-room authorization on `sync-update-rooms`; all clients receive invalidation. | Information leakage/traffic. | Scope broadcasts. |
| S-52 | Low | No CSRF/rate limiting on REST heads-up/detail. | Abuse potential. | Apply standard API protections. |
| S-53 | Medium | Errors from async socket handlers are unhandled; malformed data can produce unhandled rejections. | Process stability risk. | Wrap handlers; emit defined errors. |

### 11.7 Client: create, join, routing

| ID | Severity | Implemented behavior | Impact | Parity guidance |
|---|---|---|---|---|
| C-01 | High | `createRoom` emits create then immediately fetches list/detail without an ack. | Race can bounce to the list, show `Room not found!`, or later produce `already in this room`. | Await an ack before fetching/navigating. |
| C-02 | High | `joinRoom` fetches detail before emitting join and navigates before confirmation. | UI can show a room the user did not successfully join; duplicate errors appear after navigation. | Ack join then navigate; handle errors before route change. |
| C-03 | Medium | `loadRoomInfo` only replaces existing `roomList` entries; it never inserts. | Hidden/filtered rooms and list races leave `currentRoom` undefined despite a successful detail fetch. | Insert/replace by code in the store. |
| C-04 | Low | Empty join input is not validated; it can request `GET /room/` and emit `sync-join {ID:''}`. | Confusing errors; invalid server work. | Validate/trim client-side. |
| C-05 | High | `SyncRoom.mounted` checks only `currentRoom == undefined`, not whether it matches `route.params.key`. | In-app navigation to another room can keep the old room while the URL changes. | Compare route code and switch/leave as needed. |
| C-06 | Medium | `App.vue` keys the router view by `$route.query`, not `params`; same-route param changes may reuse the component. | Room view may not remount/join on code change. | Key by route code or watch params. |
| C-07 | Medium | Direct `/sync/0` can fetch detail but never insert into `roomList` due server filtering. | Broken room UI. | Reject 0 or stop filtering. |
| C-08 | Medium | `loadRoomInfo` failure resets `currentRoomID` and redirects even when called as a background refresh. | A temporary error kicks the user out of a live room. | Only redirect on explicit load/navigation, not background refresh. |
| C-09 | Medium | All sync creates/joins/leaves are fire-and-forget; no ack/timeout. | No way to distinguish success from lost event before UI changes. | Add acks to target protocol. |

### 11.8 Client: selection and player

| ID | Severity | Implemented behavior | Impact | Parity guidance |
|---|---|---|---|---|
| C-10 | High | Viewer's `sync-selectSeries` handler calls `selectSeries(ID,false)`, which attempts `handleVideoChange(-1,-1,-1)` with `silent=false` and rejects for non-owners. | Viewer keeps old movie/episode coordinates after a series switch; source can be wrong or empty. | Reset viewer selection from the room state without owner guard. |
| C-11 | High | Server does not broadcast clear; viewer clear path also rejects. | Late/old selection persists until the next explicit change. | Broadcast clear and handle it on viewers. |
| C-12 | Medium | `handleVideoChange` hard-codes `GerDub` rather than the user's preferred language. | Unexpected audio/subtitle selection. | Use preferred language or explicit lang. |
| C-13 | Medium | Selecting the currently selected movie/season clears the whole selection (`handleVideoChange()` with defaults). | Accidental click clears room content. | Separate "clear" affordance or ignore same-click. |
| C-14 | Medium | `changeSeason` always selects episode 1. | Broken selection if episode 1 is missing. | Choose first existing episode or let server validate. |
| C-15 | Medium | `handleVideoChange` uses 200 ms/100 ms timers and does not cancel on unmount. | Store/player mutate after navigation; race with a newer selection. | Await media load (`loadedmetadata`) and cancel timers. |
| C-16 | Medium | `sync-video-change` handler calls `loadRoomInfo` immediately, before the 300 ms local update. | Room refresh can race local coordinates; no functional guarantee of consistency. | Apply selection from the event/room DTO deterministically. |
| C-17 | Medium | Viewer `switchTo`/Next/Prev reject with an unhandled promise. | Console errors; no user feedback. | Hide controls or catch and toast. |
| C-18 | Medium | Viewer `canPlay=false` blocks UI but not `trigger`; incoming actions mutate the video regardless of readiness. | `currentTime` assignment can throw if media is not loaded. | Guard `readyState`, catch `play()` rejection. |
| C-19 | Low | `trigger` does not catch autoplay rejection. | Viewer may remain paused with no explanation. | Surface a "click to join playback" prompt. |
| C-20 | Low | Speed/volume/fullscreen are local and not synchronized; speed causes drift. | Viewers diverge. | Hide speed or sync it (new behavior). |
| C-21 | Low | `showVideo` is true if any coordinate is set, even if incomplete; `videoSrc` may be empty. | Empty player/control area. | Normalize selection completeness. |
| C-22 | Low | Default `currentLanguage` is `''`; initial restore compares to `entityInfos.lang` and usually takes the language-change branch. | Extra language handling; harmless but confusing. | Initialize from room/selection. |

### 11.9 Client: lifecycle, sockets, and errors

| ID | Severity | Implemented behavior | Impact | Parity guidance |
|---|---|---|---|---|
| C-23 | High | There is no automatic rejoin after Socket.IO reconnect. | Owner/viewer UI remains but server no longer has the socket in the room; actions fail. | Rejoin on `connect` or reset room UI; document deviation. |
| C-24 | High | `unmounted` does not clear the 800 ms mount timer or heads-up interval. | Timers run after navigation; `currentRoom.ID` may throw; stale HTTP requests. | Store and clear all timers. |
| C-25 | Medium | `watchListChange` listener is added only when `isOwner` at mount and never removed. | Leak; promoted users miss updates; demoted users keep receiving; cross-room updates. | Register/unregister with ownership and component scope. |
| C-26 | Medium | `off(event)` without a handler removes all listeners for that event on the singleton socket. | Can remove listeners owned by other components. | Always pass the handler reference. |
| C-27 | Medium | `timeUpdate` uses `route.query.id` in a `params.key` route. | Sync progress is never persisted; silent data loss. | Use the selected series/watchable UUID. |
| C-28 | Medium | REST errors assume `response.data.error.message`; production body lacks it. | `undefined` toasts; transport failures throw. | Standardize errors and guard response shape. |
| C-29 | Medium | Axios interceptor returns `error.response` instead of rejecting. | Callers cannot distinguish HTTP errors from normal responses; network errors yield `undefined`. | Use `try/catch`/status checks in the port. |
| C-30 | Low | Promotion success toast fires before the server result. | False success on failure. | Wait for ack/room update. |
| C-31 | Medium | Beta gate is client-only and parent listeners remain mounted when disabled. | Hidden UI still receives sync traffic; endpoints are not gated. | Server-side access control or clear route gate. |
| C-32 | Low | `currentRoom` getter is cast to a non-optional room but can return `undefined`. | Runtime errors on `.ID`/`.members` access. | Return `null`/`undefined` type and guard. |
| C-33 | Low | Room card title is blank until the index series list is loaded. | Empty cards on first load. | Include series summary in list DTO or prefetch index. |
| C-34 | Low | `syncStore.loadWatchList` is dead code; two `loadWatchList` APIs exist. | Confusion/maintenance. | Remove or unify. |
| C-35 | Low | `main.ts` `connect_error` reads `socket.auth.type` before auth is guaranteed. | Possible TypeError on early error. | Optional chaining/init auth. |
| C-36 | Low | No connection-state indicator or "reconnecting" overlay in sync. | Users cannot tell why controls fail. | Add UI state in target. |
| C-37 | Low | `selectSeries`/remote handler call `loadRoomInfo` multiple times per action. | Extra requests and races. | Deduplicate/refresh from event payload. |

### 11.10 Target-v2 porting hazards

These are not bugs in the legacy feature; they are mismatches that will cause a naive port to fail.

| ID | Severity | Mismatch | Impact | Mapping guidance |
|---|---|---|---|---|
| T-01 | High | Target `syncRooms` uses `UUID`, `series_UUID`, `watchableEntity_UUID`; legacy uses public `ID`, legacy `seriesID`, `entityInfos`. | A direct copy of legacy handlers cannot compile/store correctly. | Choose a DTO/schema mapping (§12.3–§12.7); add `code` and `entityInfos` or derive them. |
| T-02 | High | Target has no `/room` route and no sync socket handlers. | Feature absent. | Add router + initialize handlers in `client.socket.ts` or a dedicated module. |
| T-03 | High | Target auth state is `socket.data.auth` with `{authToken,uniqueID,user}`, not `socket.auth` with `{token,type}`. | Legacy code reads undefined auth fields. | Use `socket.data.auth.user`; add sync state under `socket.data`. |
| T-04 | High | Target `getIO()` is typed with `ClientToServerEvents`/`ServerToClientEvents`; no sync events exist in those maps. | Type errors or casts. | Extend `packages/Types/src/socket/events.ts`. |
| T-05 | High | Target Nuxt `useSocket` is a module-level singleton; calling it during SSR can share a socket/client state across requests. | Cross-request leakage; hydration mismatch; memory leaks. | Guard with `import.meta.client`; only connect after mount; never store socket in Pinia. |
| T-06 | High | Target media uses `series_UUID`, `watchableEntity_UUID`, and `/video/:watchableEntityUUID`. | Legacy coordinate-based selection/videoSrc does not work. | Resolve coordinates to watchable entity; use target `selectedWatchableEntity` and video URL. |
| T-07 | High | Target Hono error handling is not Express `ErrorHelper`; no global JSON error handler is installed. | Inconsistent status/body; Nuxt client parsing fails. | Add `app.onError` with a stable JSON shape. |
| T-08 | Medium | Target `authMiddleware` sets `c.get('credentials')`, not `req.credentials`; token may come from header or query. | Legacy route code does not compile. | Use `c.get('credentials').user` and `authMiddleware`. |
| T-09 | Medium | Target `client.socket.ts` disconnect only deletes `socketStateMap`; no sync cleanup. | Rooms leak after disconnect. | Add sync leave on `disconnect`. |
| T-10 | Medium | Target has per-tab `uniqueID` but legacy membership is by account UUID. | Multi-tab behavior differs. | Decide membership key; document. |
| T-11 | Medium | Target `RemoteSocket` exposes `data`, not legacy `auth`. | `toAllSockets` filters break. | Use `s.data.auth` and `s.data.sync`. |
| T-12 | Medium | Target server uses 4-space formatting and `.js` ESM imports; legacy is CommonJS-ish Express. | Copy/paste won't fit build. | Follow target style and `verbatimModuleSyntax`/NodeNext. |
| T-13 | Medium | Target client already has `SocketConnection.client.vue` and global socket listeners. | Duplicate listeners/reconnects if sync is added naively. | Centralize lifecycle; scope sync listeners. |
| T-14 | Medium | Target `ExtendedVideo` takes `videoSrc` as a prop and exposes `trigger`, `videoData`, `videoLoading`. | Legacy `SyncRoom` assumes watch-store-computed src and a direct ref to the legacy component. | Bind `videoSrc` from selected watchable entity; keep ref/expose contract. |
| T-15 | Low | Target `syncRooms` table is currently unused and its `members` JSON is parsed natively. | Legacy `JSON.stringify/parse` boundary will double-encode. | Remove stringification at DB boundary; map DTO explicitly. |
| T-16 | Low | Target `created_at`/`updated_at` are library timestamps; legacy uses numeric ms. | Relative-time formatting can break. | Normalize to numeric ms in DTO. |

### 11.11 Which quirks should the port preserve?

If the goal is **strict observable parity**, preserve:

- exact event names and payloads (including `sync-video-info` request/response),
- exact success/error strings,
- owner-only selection/actions,
- one owner per room,
- first-member promotion on owner leave,
- room deletion on last leave,
- room list omitting `entityInfos`,
- fire-and-forget playback with no server clock,
- `sync-skip` for timeline seeks (unless the client is also updated),
- client-side random numeric room codes if external clients depend on them.

If the goal is a **safe port with the same UX**, fix deliberately and document:

- awaited/unique room creation and unique code index,
- clear `socket` state on failed create/join/leave,
- room-scoped broadcasts,
- atomic member updates,
- broadcast selection clear / atomic series change,
- validate entity existence and ownership,
- heads-up correlation/ack,
- rejoin after reconnect or explicit stale-state reset,
- watch-progress persistence using the watchable UUID,
- standardized JSON errors,
- no token logging,
- cleanup of all client timers/listeners.

The acceptance matrix in §10 lets the port choose which column is authoritative per test.

---

## 12. Porting to Hono + Nuxt 4 SSR

This section is the build guide for the target stack. It assumes the reader has read §§1–11 and treats the legacy behavior as the product contract. The target repository already has the media model, authentication, Hono server, Socket.IO server, Pinia, and a Nuxt application shell; it has **no sync feature**. The work is therefore additive, but it must not copy legacy implementation details that depend on Express, the legacy database, or a browser-only SPA.

The target paths below are relative to the `origin/v2` layout:

| Concern | Target path |
|---|---|
| Hono app, HTTP server, Socket.IO server | `apps/CineFinnServer/src/index.ts` |
| Client socket authentication and connection | `apps/CineFinnServer/src/sockets/index.ts`, `apps/CineFinnServer/src/sockets/client.socket.ts` |
| REST routers | `apps/CineFinnServer/src/routes/*.ts` |
| Auth middleware / `AuthedVars` | `apps/CineFinnServer/src/middleware/auth.ts` |
| Database tables and table handles | `apps/CineFinnServer/src/database.ts` |
| Shared model types | `packages/Types/src/models/system.ts`, `packages/Types/src/models/media.ts` |
| Shared socket types | `packages/Types/src/socket/auth.ts`, `packages/Types/src/socket/events.ts` |
| Nuxt app | `apps/CineFinnClientNuxt/app/` |
| Nuxt socket composable | `apps/CineFinnClientNuxt/app/composables/useSocket.ts` |
| Nuxt socket listener component | `apps/CineFinnClientNuxt/app/components/SocketConnection.client.vue` |
| Nuxt player | `apps/CineFinnClientNuxt/app/components/ExtendedVideo.vue` |
| Nuxt watch page | `apps/CineFinnClientNuxt/app/pages/watch/[SID].vue` |
| Nuxt index/selection store | `apps/CineFinnClientNuxt/app/stores/index.store.ts` |

### 12.1 What must survive the port

These are product behaviors, not implementation choices. The acceptance matrix in §10 is the verification tool.

| # | Contract |
|---|---|
| P-01 | Any authenticated user can list rooms and see room code, member names/roles, series reference, and creation time. |
| P-02 | Any authenticated user can create a room. The creator becomes the only owner. Room codes remain short numeric strings and appear in `/sync/<code>`. |
| P-03 | Joining adds a viewer by account UUID. The same account cannot join the same room twice. |
| P-04 | Only the owner may change series, change the playing entity/language, or relay playback actions. |
| P-05 | Series and entity selection are persisted in the room; a detail fetch reflects the current selection. |
| P-06 | Owner playback actions are relayed to other connected members in the same room, except the sender. Playback position is not stored server-side; the heads-up endpoint is the snapshot mechanism. |
| P-07 | The room list omits `entityInfos`; the room detail includes it. |
| P-08 | Promotion transfers ownership: exactly one member has `role = 1`; everyone else becomes `role = 0`. |
| P-09 | Leaving removes the member. If the room becomes empty it is deleted. If the owner leaves and members remain, one remaining member is promoted. |
| P-10 | Disconnecting is equivalent to leaving. |
| P-11 | A viewer can request a live snapshot from the owner through `GET /room/:code/headsup`; the owner’s player supplies `{ currentTime, isPlaying }`. |
| P-12 | A non-owner cannot promote, select content, or relay playback, even if the UI is bypassed. |
| P-13 | Sync requires authentication on both HTTP and Socket.IO. |

### 12.2 Deliberate target deviations

The port should preserve the UX above while fixing the defects that make a literal copy unsafe or incompatible with the target stack. These are **implementation fixes**, not new product features. Each deviation must be reflected in the client and in the §10 matrix.

| ID | Deviation | Reason | Legacy reference |
|---|---|---|---|
| D-01 | The database primary key is a UUID; the public numeric code is a separate unique `code` column. | Target schema already uses UUID PKs; preserving the code keeps URLs and event payloads stable. | §4.5 |
| D-02 | `seriesID` in the public DTO contains the target series UUID. `watchableEntity_UUID` is stored and exposed in detail DTOs. | Target media has UUIDs and a per-language watchable entity; legacy coordinates alone cannot address the video route. | T-01/T-06 |
| D-03 | Members are stored as native JSON with `username`; the wire DTO maps `username` to `name`. | Target MySQL driver does not need stringified JSON; preserving `name` on the wire keeps the legacy UI contract. | T-15 |
| D-04 | Room creation awaits the uniqueness check and a unique DB index enforces it. Duplicate create returns the historical error string and does not insert. | Intended historical behavior; fixes S-01/S-02/S-05/CREATE-03/CREATE-05. | §6.5 |
| D-05 | `socket.data.sync` is assigned only after the room/member write succeeds and is cleared on every failure path. | Prevents broken owner checks and stale state. Fixes S-03/S-25/JOIN-03. | §6.14 |
| D-06 | Room codes are normalized and validated server-side (`0`–`10000`, decimal string). Lookup uses the full string, not `parseInt`. | Stops arbitrary/partial codes while preserving the generated range. Fixes S-06/S-11/S-41. | §3.4 |
| D-07 | `0` is a valid, listable room code. | The legacy client generator can produce `"0"`; hiding it creates an unreachable room. Fixes S-10/C-07. | §3.4 |
| D-08 | Owner checks look up the membership first and no-op/emit a defined error instead of throwing. | Fixes S-05 and makes malformed clients safe. | §6.4 |
| D-09 | A promote target that is not a member returns immediately and leaves ownership unchanged. | Fixes S-22 (ownerless room). | §6.9 |
| D-10 | Selection changes are atomic: changing series clears the old entity and broadcasts a clear; clearing all coordinates broadcasts too. | Fixes S-13/S-14/C-10/C-11. | §6.8, §6.10 |
| D-11 | The server resolves the selected coordinates/language to a target `watchableEntity_UUID`; invalid combinations are rejected with a `sync-message` error. | Target playback needs a watchable entity; prevents broken `videoSrc`. Fixes S-15. | §3.3 |
| D-12 | Playback actions are validated against a closed union and numeric/boolean shapes. | Prevents crashes in the player. Fixes S-16/S-53. | §6.11 |
| D-13 | REST errors use one stable JSON envelope with a real HTTP status (`400`, `401`, `403`, `404`, `409`, `504`). | Nuxt `$fetch` and the client need a parseable body; Express production body is unusable. Fixes S-38/S-39/C-28. | §5.5 |
| D-14 | Heads-up uses a Socket.IO acknowledgement with a 15 s timeout instead of an event listener plus `removeAllListeners`. The HTTP endpoint and response body stay the same. | Removes the race and listener theft. Fixes S-43. | §6.12 |
| D-15 | The client rejoins the current room once after a Socket.IO reconnect, or resets the room UI if rejoin fails. | Without it the UI looks live but the server no longer has the socket in the room. Fixes C-23. | §7.11 |
| D-16 | The sync page persists watch progress with the selected `watchableEntity.UUID`, never `route.query.id`. | The legacy path silently writes nothing. Fixes C-27. | §7.7 |
| D-17 | `sync-skipTimeline` is emitted for timeline seeks; the viewer accepts both `sync-skip` and `sync-skipTimeline`. | Makes the existing event meaningful. Fixes S-17. | §7.6 |
| D-18 | Auth tokens are never logged. | Fixes S-49. | §5.7 |

The optional Socket.IO acknowledgements in §12.5 are additive: the server still emits the legacy `sync-message`/`sync-update-rooms` events, so a client that does not pass an acknowledgement callback still works. The Nuxt client uses acknowledgements for create/join/leave/promote so it does not navigate before the server commits.

### 12.3 Target model: public code, internal UUID

The target `syncRooms` table already exists at `origin/v2` but is unused. Its current shape is:

```ts
// packages/Types/src/models/system.ts (current target)
export interface SyncRoom {
    UUID: string;
    series_UUID: string;
    watchableEntity_UUID: string;
    members: SyncRoomMember[];
}

export interface SyncRoomMember {
    UUID: string;
    username: string;
    role: number;
}
```

That shape cannot represent the legacy feature by itself:

- there is no public room code for `/sync/<code>` or the `ID` field used by every event;
- there is no `entityInfos` (coordinates and language) for backward-compatible detail DTOs;
- `watchableEntity_UUID` alone is not enough to reconstruct movie/season/episode coordinates without joins;
- it does not say whether `members` is stored as JSON text or native JSON (target uses native JSON).

**Decision: keep the numeric room code as a first-class public identifier and add the missing columns.** The UUID remains the primary key. Do **not** replace the public code with the UUID. Reasons:

1. The URL contract `/sync/<code>`, the event payloads, and the generated 0–10000 range are part of the current UX.
2. Short codes are easy to read aloud; changing to UUIDs is a product change.
3. A separate `code` column also gives a natural unique constraint and preserves legacy row identity in logs.
4. A UUID-only URL can be added later as an additional route, without removing the code route.

Alternative rejected: use `UUID` as the public `ID` and change every event/URL. It is simpler in the database but breaks parity and adds no user-visible value.

### 12.4 Target database schema and types

Update `apps/CineFinnServer/src/database.ts` so the table has a unique public code, native JSON members, the legacy coordinates, and the resolved watchable entity:

```ts
await database.createTable('syncRooms', {
    options: {
        timestamps: true,
        PK: 'UUID',
        K: ['code', 'series_UUID'],
    },
    UUID: UUID_FIELD, // varchar(40), NOT NULL
    code: {
        type: 'varchar(16)',
        null: false,
    },
    series_UUID: UUID_FIELD, // empty string until the owner selects a series
    watchableEntity_UUID: {
        type: 'varchar(40)',
        null: true,
    },
    entityInfos: {
        type: 'json',
        null: true,
        json: true,
    },
    members: {
        type: 'json',
        null: false,
        json: true,
    },
});
```

`K` is a key/index hint, not a uniqueness guarantee. Add the uniqueness constraint explicitly after table creation:

```ts
await database.pool.query(`
    CREATE UNIQUE INDEX ux_syncRooms_code ON syncRooms (code)
`);
```

If the migration runs more than once, guard it with `information_schema.statistics` or use a migration tool. A duplicate-code insert must surface as a known duplicate-key error, not as a generic 500.

Recommended shared types:

```ts
// packages/Types/src/models/system.ts
import type { Langs } from './media.js'; // adjust to the target export

export interface SyncRoomEntityInfos {
    season: number;
    episode: number;
    movie: number;
    lang: Langs;
}

export interface SyncRoomStoredMember {
    UUID: string;
    username: string;
    role: 0 | 1;
}

export interface SyncRoom {
    UUID: string;
    code: string;
    series_UUID: string;
    watchableEntity_UUID: string | null;
    entityInfos: SyncRoomEntityInfos | null;
    members: SyncRoomStoredMember[];
}
```

Do not persist `created_at`/`updated_at` yourself; the target `timestamps: true` option manages them. Normalize them to numbers in the DTO:

```ts
function timestampMs(value: number | string | Date | undefined): number {
    if (value == undefined) return Date.now();
    if (value instanceof Date) return value.getTime();
    if (typeof value === 'number') return value;
    const parsed = Date.parse(value);
    return Number.isNaN(parsed) ? Date.now() : parsed;
}
```

The legacy `created_at` was `Date.now()`; the target `timestamps` columns may be `BIGINT` or SQL timestamps. The DTO must always be a number so `new Date(created_at)` and relative-time formatting keep working.

### 12.5 Public wire types

Add these types to `packages/Types/src/socket/events.ts` (or a dedicated `sync.ts` imported there). The public room DTO deliberately keeps legacy field names so the sync UI and acceptance tests do not need a second vocabulary.

```ts
import type { Langs } from '../models/media.js';
import type { SyncRoomEntityInfos } from '../models/system.js';

export type SyncRole = 0 | 1;

export interface SyncRoomMemberDTO {
    UUID: string;
    name: string; // mapped from stored username
    role: SyncRole;
}

/** GET /room item. entityInfos is omitted intentionally. */
export interface SyncRoomListItemDTO {
    ID: string;
    seriesID: string; // target series UUID, or '' when unselected
    members: SyncRoomMemberDTO[];
    created_at: number;
}

/** GET /room/:code item. */
export interface SyncRoomDetailDTO extends SyncRoomListItemDTO {
    entityInfos?: SyncRoomEntityInfos;
    watchableEntityUUID?: string | null;
}

export interface SyncMessage {
    type: 'success' | 'error';
    message: string;
}

export interface SyncAck<T = undefined> {
    ok: boolean;
    message?: string;
    data?: T;
}

export type SyncVideoAction = 'sync-playback' | 'sync-skip' | 'sync-skipTimeline';

export interface SyncVideoActionPayload {
    action: SyncVideoAction;
    value: boolean | number | string;
    time?: number;
}

export interface SyncVideoChangePayload {
    season: number;
    episode: number;
    movie: number;
    langchange: boolean;
    lang: Langs;
    /** Additive target field; absent from legacy broadcasts. */
    watchableEntityUUID?: string | null;
}

export interface SyncVideoInfoSnapshot {
    currentTime: number;
    isPlaying: boolean;
}
```

Event maps:

```ts
export interface ServerToClientEvents {
    // existing target events...

    'sync-update-rooms': () => void;
    'sync-message': (obj: SyncMessage) => void;
    'sync-video-action': (obj: SyncVideoActionPayload) => void;
    'sync-selectSeries': (obj: { ID: string }) => void;
    'sync-video-change': (obj: SyncVideoChangePayload) => void;

    /**
     * Heads-up request from the server to the owner socket.
     * The owner must call the acknowledgement with its player snapshot.
     * This replaces the legacy two-event request/response dance.
     */
    'sync-video-info': (ack: (snapshot: SyncVideoInfoSnapshot) => void) => void;
}

export interface ClientToServerEvents {
    // existing target events...

    'sync-create': (
        obj: { ID: string },
        ack?: (result: SyncAck<SyncRoomDetailDTO>) => void,
    ) => void;
    'sync-join': (
        obj: { ID: string },
        ack?: (result: SyncAck<SyncRoomDetailDTO>) => void,
    ) => void;
    'sync-leave': (
        obj: { ID: string },
        ack?: (result: SyncAck) => void,
    ) => void;
    'sync-selectSeries': (
        obj: { ID: string },
        ack?: (result: SyncAck) => void,
    ) => void;
    'sync-promote': (
        obj: { userUUID: string },
        ack?: (result: SyncAck) => void,
    ) => void;
    'sync-video-change': (
        obj: SyncVideoChangePayload,
        ack?: (result: SyncAck<{ watchableEntityUUID: string | null }>) => void,
    ) => void;
    'sync-video-action': (
        obj: SyncVideoActionPayload,
        ack?: (result: SyncAck) => void,
    ) => void;
}
```

Notes:

- `sync-video-info` appears **only** in `ServerToClientEvents` in the target. The owner responds through the callback, not by emitting a second event. If strict legacy-client compatibility is required, also accept the legacy `ClientToServerEvents['sync-video-info']` and resolve the pending heads-up with that payload; do not run both paths simultaneously.
- `sync-create` etc. still accept a second argument. Socket.IO treats the last function argument as the acknowledgement callback. Legacy clients that do not send it are unaffected.
- Keep `ID` as a string on the wire. Never send a number; normalize at the server boundary before comparison.

### 12.6 Room code validation and lookup

Use one function everywhere:

```ts
const ROOM_CODE_RE = /^\d{1,5}$/;

export function normalizeRoomCode(input: unknown): string | null {
    if (typeof input === 'number' && Number.isInteger(input)) input = String(input);
    if (typeof input !== 'string') return null;
    const raw = input.trim();
    if (!ROOM_CODE_RE.test(raw)) return null;
    const value = Number(raw);
    if (!Number.isSafeInteger(value) || value < 0 || value > 10_000) return null;
    return String(value);
}
```

Rules:

- `"0001"` normalizes to `"1"`; document whether leading zeros are accepted. This is harmless because the code is a string but numeric identity. If exact formatting must be preserved, store the raw code instead and skip the `Number` normalization.
- `"12abc"` is rejected; it is **not** room 12.
- `"0"` is valid and must appear in `GET /room`.
- `"10000"` is valid.
- An empty string, negative number, float, object, or `undefined` is invalid.
- Always compare normalized strings. Use `===`, never `==`.
- `GET /room/:code` must call `normalizeRoomCode` before a DB lookup and return `400`/`404` for invalid codes, not a partial match.

### 12.7 Entity mapping: legacy coordinates to target watchable entity

Legacy `entityInfos` uses:

```ts
{ season, episode, movie, lang }
```

where:

- a movie selection is `{ season: -1, episode: -1, movie: N, lang }`, with `movie` **1-based**;
- an episode selection is `{ season: S, episode: E, movie: -1, lang }`;
- nothing selected is `{ season: -1, episode: -1, movie: -1, lang }` (the language may still be present);
- `lang` is a `Langs` string.

The target import writes `Movie.movie_IDX` starting at **1** (`i++` before the insert), and episode `season_IDX`/`episode_IDX` come from the source’s displayed season/episode numbers. Verify this against the current import before coding, but for the current target revision the legacy numeric values map directly to target columns:

```ts
async function resolveWatchableEntity(
    seriesUUID: string,
    infos: SyncRoomEntityInfos,
): Promise<WatchableEntity | null> {
    if (infos.movie !== -1) {
        const movie = await moviesTable.getOne({
            serie_UUID: seriesUUID,
            movie_IDX: infos.movie,
            unique: true,
        });
        if (!movie) return null;
        return await watchableEntitysTable.getOne({
            watchable_UUID: movie.UUID,
            lang: infos.lang,
            unique: true,
        }) ?? null;
    }

    if (infos.season !== -1 && infos.episode !== -1) {
        const episode = await episodesTable.getOne({
            serie_UUID: seriesUUID,
            season_IDX: infos.season,
            episode_IDX: infos.episode,
            unique: true,
        });
        if (!episode) return null;
        return await watchableEntitysTable.getOne({
            watchable_UUID: episode.UUID,
            lang: infos.lang,
            unique: true,
        }) ?? null;
    }

    return null;
}
```

If the target import ever changes to 0-based indexes, adapt this function only; do not change the wire contract.

Persist both:

- `entityInfos` — for the legacy DTO and for clients that render coordinates;
- `watchableEntity_UUID` — for the target player and for direct selection.

When the room has no selection, persist `entityInfos: null` and `watchableEntity_UUID: null`. When the selection is cleared, do the same atomically.

`sync-selectSeries` must clear the old entity in the same write:

```ts
await syncRoomsTable.update(
    { UUID: room.UUID },
    {
        series_UUID: seriesUUID,
        entityInfos: null,
        watchableEntity_UUID: null,
    },
);
```

That is a deliberate fix for S-13. Broadcast both `sync-selectSeries` and, to room members, `sync-video-change` with `-1,-1,-1,null` (or require the client to reset from `sync-selectSeries`). Choose one; do not rely on the legacy viewer’s owner-only reset path.

### 12.8 Hono route implementation

Create `apps/CineFinnServer/src/routes/room.ts`:

```ts
import { Hono } from 'hono';
import { HTTPException } from 'hono/http-exception';
import { authMiddleware } from '../middleware/auth.js';
import { syncRoomsTable } from '../database.js';
import {
    normalizeRoomCode,
    roomToListItemDTO,
    roomToDetailDTO,
} from '../sync/room.mapper.js';
import { requestOwnerSnapshot } from '../sync/headsup.js';

export const roomRouter = new Hono()
    .get('/', authMiddleware, async (c) => {
        const rows = await syncRoomsTable.get({});
        return c.json(rows.map(roomToListItemDTO));
    })
    .get('/:code', authMiddleware, async (c) => {
        const code = normalizeRoomCode(c.req.param('code'));
        if (code == null) {
            throw new HTTPException(400, { message: 'Invalid Room ID!' });
        }

        const room = await syncRoomsTable.getOne({ code, unique: true });
        if (room == undefined) {
            throw new HTTPException(404, { message: 'Room not found!' });
        }

        return c.json(roomToDetailDTO(room));
    })
    .get('/:code/headsup', authMiddleware, async (c) => {
        const code = normalizeRoomCode(c.req.param('code'));
        if (code == null) {
            throw new HTTPException(400, { message: 'Invalid Room ID!' });
        }

        const room = await syncRoomsTable.getOne({ code, unique: true });
        if (room == undefined) {
            throw new HTTPException(404, { message: 'Room not found!' });
        }

        const user = c.get('credentials').user;
        const member = room.members.find((m) => m.UUID === user.UUID);
        if (!member || member.role !== 0) {
            throw new HTTPException(403, {
                message: 'You are either not in the room or the owner!',
            });
        }

        const snapshot = await requestOwnerSnapshot(code);
        return c.json(snapshot);
    });
```

Mount it in `src/index.ts` next to the other routers:

```ts
.route('/room', roomRouter)
```

The route order matters only if you add a catch-all; `/:code` and `/:code/headsup` are distinct.

#### 12.8.1 Stable error envelope

The target has no global `app.onError` today. Add one in `src/index.ts` before `serve()` so Nuxt always receives JSON:

```ts
import { HTTPException } from 'hono/http-exception';
import { ZodError } from 'zod';

app.onError((err, c) => {
    if (err instanceof HTTPException) {
        return c.json(
            {
                message: err.message,
                error: { message: err.message },
            },
            err.status,
        );
    }

    if (err instanceof ZodError) {
        const message = err.issues.map((i) => i.message).join('; ') || 'Invalid request body';
        return c.json({ message, error: { message } }, 400);
    }

    console.error('[room] unhandled error', err);
    return c.json(
        {
            message: 'Internal server error',
            error: { message: 'Internal server error' },
        },
        500,
    );
});
```

Why both `message` and `error.message`?

- `message` is the natural Nuxt `$fetch`/`FetchError` shape and the new client’s primary read.
- `error.message` keeps the legacy client’s `response.data.error.message` path working during migration.
- Status codes are now meaningful. Document the deliberate difference from the legacy generic 500.

Auth middleware throws `HTTPException(401, { message: 'Missing auth-token in headers' })` or `Invalid auth-token`, so those become the same envelope automatically. Do not add sync-specific auth logic; use `authMiddleware` for every room endpoint.

#### 12.8.2 DTO mappers

```ts
import type { SyncRoom } from '@cinefinn/types/models/system';
import type { timestamped } from '@cinefinn/types/shared';
import type {
    SyncRoomDetailDTO,
    SyncRoomListItemDTO,
} from '@cinefinn/types/socket';

type SyncRoomRow = SyncRoom & timestamped;

export function roomToListItemDTO(room: SyncRoomRow): SyncRoomListItemDTO {
    return {
        ID: room.code,
        seriesID: room.series_UUID || '',
        members: room.members.map((m) => ({
            UUID: m.UUID,
            name: m.username,
            role: m.role === 1 ? 1 : 0,
        })),
        created_at: timestampMs(room.created_at),
    };
}

export function roomToDetailDTO(room: SyncRoomRow): SyncRoomDetailDTO {
    return {
        ...roomToListItemDTO(room),
        entityInfos: room.entityInfos || undefined,
        watchableEntityUUID: room.watchableEntity_UUID || null,
    };
}
```

`roomToListItemDTO` must **not** include `entityInfos` or `watchableEntityUUID`; this preserves the legacy projection and keeps the list payload small. The detail DTO includes both.

#### 12.8.3 Heads-up implementation

Add `src/sync/headsup.ts`:

```ts
import { HTTPException } from 'hono/http-exception';
import { getIO } from '../utils.js';
import { syncRoomsTable } from '../database.js';
import type { SyncVideoInfoSnapshot } from '@cinefinn/types/socket';

const HEADSUP_TIMEOUT_MS = 15_000;

export async function requestOwnerSnapshot(
    code: string,
): Promise<SyncVideoInfoSnapshot> {
    const io = getIO();
    const room = await syncRoomsTable.getOne({ code, unique: true });
    if (!room) throw new HTTPException(404, { message: 'Room not found!' });

    const ownerUUIDs = new Set(
        room.members.filter((m) => m.role === 1).map((m) => m.UUID),
    );

    const sockets = await io.fetchSockets();
    const ownerSocket = sockets.find((s) => {
        if (s.data.auth.type !== 'client') return false;
        if (s.data.sync?.code !== code) return false;
        return ownerUUIDs.has(s.data.auth.user.UUID);
    });

    if (!ownerSocket) {
        throw new HTTPException(503, {
            message: 'Owner connection currently not available!',
        });
    }

    try {
        const snapshot = await io
            .to(ownerSocket.id)
            .timeout(HEADSUP_TIMEOUT_MS)
            .emitWithAck('sync-video-info');
        if (
            snapshot == null ||
            typeof snapshot.currentTime !== 'number' ||
            typeof snapshot.isPlaying !== 'boolean'
        ) {
            throw new Error('Invalid owner snapshot');
        }
        return snapshot;
    } catch (err) {
        console.error('[room] heads-up failed', code, err);
        throw new HTTPException(504, {
            message: 'No response from rooms owner!',
        });
    }
}
```

`io.to(socketId).timeout().emitWithAck()` requires Socket.IO ≥ 4.6; the target has 4.8. If the TypeScript event map does not infer the ack, cast the socket/operator to a narrow interface rather than using `any` throughout:

```ts
interface HeadsupSocket {
    timeout(ms: number): {
        emitWithAck(event: 'sync-video-info'): Promise<SyncVideoInfoSnapshot>;
    };
}
```

The HTTP statuses are deliberate: `503` for no live owner, `504` for an owner that did not answer. The body messages are the exact legacy strings, so UI text does not change. If strict status parity is required, use `500` for both and document it.

The owner client must register the acknowledgement handler:

```ts
socket.on('sync-video-info', (ack) => {
    const player = playerRef.value;
    ack({
        currentTime: player?.videoData?.currentTime ?? 0,
        isPlaying: player?.videoData?.isPlaying ?? false,
    });
});
```

Do not gate this on a client-side `isOwner` boolean that may be stale. The server only sends the request to a socket whose authenticated user is a stored owner and whose `socket.data.sync.code` matches. If the local player is missing, return zeros rather than throwing.

### 12.9 Socket.IO implementation

Create `src/sync/sync.socket.ts` and export `initializeSyncSocket(socket)`. Do **not** register a second `SocketConsumerMeta` with `type: 'client'`: the registry is a `Map` keyed by type and the existing client entry would be overwritten. Call the initializer from the existing `clientSocket.connectionFunction`, after the auth data is available and before/alongside the existing disconnect handler.

```ts
// src/sockets/client.socket.ts
import { initializeSyncSocket } from '../sync/sync.socket.js';

async function connectionFunction(socket: definedSocket) {
    // ...existing client handlers...

    initializeSyncSocket(socket);

    socket.on('disconnect', () => {
        // existing cleanup
    });
}
```

`initializeSyncSocket` owns its own `disconnect` listener for room cleanup. Socket.IO allows multiple listeners; the leave operation must be idempotent.

#### 12.9.1 Per-socket state

Extend the shared socket data type rather than using `socket.auth`/`socket.sync`:

```ts
// packages/Types/src/socket/events.ts
export interface SocketData<U = any> {
    auth: SocketAuthData<U>;
    sync?: {
        code: string;
    };
}
```

The legacy `socket.sync` is replaced by `socket.data.sync`. The legacy `socket.auth.user` is `socket.data.auth.user`. The target auth object also carries `token`, `uniqueID`, and optional RMVC fields; do not depend on them for sync.

#### 12.9.2 Shared helpers

```ts
import type { definedSocket } from '../index.js';
import { syncRoomsTable, seriesTable, moviesTable, episodesTable, watchableEntitysTable } from '../database.js';
import { getIO } from '../utils.js';
import { normalizeRoomCode, roomToDetailDTO } from './room.mapper.js';
import type { SyncMessage } from '@cinefinn/types/socket';

function userId(socket: definedSocket) {
    return socket.data.auth.user.UUID;
}

function userName(socket: definedSocket) {
    return socket.data.auth.user.username;
}

function emitError(socket: definedSocket, message: string) {
    const payload: SyncMessage = { type: 'error', message };
    socket.emit('sync-message', payload);
}

async function getRoom(code: string) {
    return await syncRoomsTable.getOne({ code, unique: true });
}

async function broadcastRoomUpdate(excludeSocketId?: string) {
    const sockets = await getIO().fetchSockets();
    for (const s of sockets) {
        if (s.data.auth.type !== 'client') continue;
        if (excludeSocketId && s.id === excludeSocketId) continue;
        s.emit('sync-update-rooms');
    }
}

async function emitToRoom(
    code: string,
    event: 'sync-selectSeries' | 'sync-video-change' | 'sync-video-action',
    payload: unknown,
    excludeSocketId?: string,
) {
    const sockets = await getIO().fetchSockets();
    for (const s of sockets) {
        if (s.data.auth.type !== 'client') continue;
        if (s.data.sync?.code !== code) continue;
        if (excludeSocketId && s.id === excludeSocketId) continue;
        // Keep the call sites typed by using a small switch instead of `any` in production.
        (s.emit as any)(event, payload);
    }
}
```

The room update is intentionally global for create/delete/member changes because every room card shows the member list and every client may be on the list page. Selection and playback events are room-scoped; that is a deliberate reduction from the legacy global `sync-update-rooms` after `sync-selectSeries` (S-21/S-31).

#### 12.9.3 Handler registration and error wrapper

```ts
export function initializeSyncSocket(socket: definedSocket) {
    socket.data.sync = undefined;

    const guard = (
        ack: ((result: any) => void) | undefined,
        fn: () => Promise<void>,
    ) => {
        fn().catch((err) => {
            console.error('[sync] handler failed', {
                socket: socket.id,
                user: socket.data.auth.user.UUID,
                code: socket.data.sync?.code,
                err,
            });
            const message = 'Internal sync error';
            emitError(socket, message);
            ack?.({ ok: false, message });
        });
    };

    socket.on('sync-create', (payload, ack) => guard(ack, async () => {
        // §12.9.4
    }));

    socket.on('sync-join', (payload, ack) => guard(ack, async () => {
        // §12.9.5
    }));

    socket.on('sync-leave', (payload, ack) => guard(ack, async () => {
        // §12.9.6
    }));

    socket.on('sync-selectSeries', (payload, ack) => guard(ack, async () => {
        // §12.9.7
    }));

    socket.on('sync-promote', (payload, ack) => guard(ack, async () => {
        // §12.9.8
    }));

    socket.on('sync-video-change', (payload, ack) => guard(ack, async () => {
        // §12.9.9
    }));

    socket.on('sync-video-action', (payload, ack) => guard(ack, async () => {
        // §12.9.10
    }));

    socket.on('disconnect', () => {
        guard(undefined, async () => {
            await leaveRoom(socket, { requireMatchingCode: false });
        });
    });
}
```

The `sync-video-info` handler belongs on the **client** owner component, not in the server initializer. The server only sends the request; the owner responds through the acknowledgement. Do not register a client-to-server `sync-video-info` relay that emits a second event, or the legacy race returns.

#### 12.9.4 `sync-create`

Contract:

1. Validate `payload.ID` with `normalizeRoomCode`.
2. Reject invalid codes with `sync-message { type:'error', message:'Invalid Room ID!' }`.
3. Check `getRoom(code)`. If it exists, emit the exact legacy message `The Room ID is already occupied, please try again!`, call `ack?.({ ok:false, message })`, and return. Do not assign `socket.data.sync`.
4. Create the row:
   - `UUID: crypto.randomUUID()`,
   - `code`,
   - `series_UUID: ''`,
   - `watchableEntity_UUID: null`,
   - `entityInfos: null`,
   - `members: [{ UUID, username, role: 1 }]`.
5. On success, set `socket.data.sync = { code }`.
6. Emit the exact success message `Room with ID ${code} successfully created!` to the creator.
7. Call `ack?.({ ok:true, data: roomToDetailDTO(room) })`.
8. Broadcast `sync-update-rooms` to all other client sockets.

If the DB throws a duplicate-key error (race), treat it as the duplicate branch. Do not rely on the pre-check alone. The unique index is the source of truth.

Legacy guard: the creator is excluded from `sync-update-rooms`; keep that if strict parity, but the creator should update its own store from the ack/response. Broadcasting to everyone including the creator is also acceptable and simpler; document the choice.

#### 12.9.5 `sync-join`

Contract:

1. Validate/normalize `payload.ID`.
2. Load the room. Missing: emit `The Room ID does not exist!`, ack failure, return. Do **not** leave `socket.data.sync` set.
3. If the user UUID is already a member:
   - emit `You are already in this room!`, ack failure, return;
   - the automatic rejoin path retries once after a short delay. The old socket's disconnect cleanup normally removes the member before the new socket connects, so the retry succeeds. If it still fails, the client resets the room UI. Do not add a special flag that lets any client bypass the duplicate-tab rule.
4. Append `{ UUID, username, role: 0 }`.
5. Persist with a transaction/row lock if possible; at minimum re-read and merge before writing.
6. Set `socket.data.sync = { code }` only after the write succeeds.
7. Broadcast `sync-update-rooms` to all client sockets (including the joiner, for parity).
8. Ack `{ ok:true, data: detailDTO }`.

If the socket is already in another room, leave that room first (or reject). Legacy overwrites `socket.sync` and leaves a stale member (S-24). The target should call `leaveRoom` for the old code before joining the new one. This is a correctness fix, not a new feature.

#### 12.9.6 `sync-leave` and disconnect cleanup

`sync-leave`:

1. Validate code.
2. If `socket.data.sync?.code !== code`, emit `You tried to leave a room that your ID is not enlisted in`, ack failure, return.
3. Call `leaveRoom(socket, { requireMatchingCode: true })`.

`leaveRoom(socket, opts)`:

1. If `socket.data.sync` is undefined, ack success/no-op.
2. Load the room. If missing, clear `socket.data.sync`, emit `The Room ID does not exist!` only for an explicit leave (not for disconnect), ack failure, and return. Clearing state is the target fix for S-25.
3. Filter **all** members with the user’s UUID (parity with legacy; this also removes a second tab’s membership).
4. If the members array is empty, delete the row.
5. If no member has `role === 1`, set the first member’s role to `1`.
6. Persist the members (or delete).
7. Clear `socket.data.sync`.
8. Broadcast `sync-update-rooms` to all client sockets.
9. Ack success for explicit leave.

Disconnect calls the same function with `requireMatchingCode:false`; it must not emit errors to a closed socket. Make the operation idempotent so a leave followed by a disconnect does not delete a second room or throw.

Use a transaction for steps 2–6. If the target DB wrapper cannot expose a transaction, use `database.pool.getConnection()` and `SELECT ... FOR UPDATE` / `COMMIT`. The legacy lost-update race is documented in S-23; do not reproduce it if the target makes locking practical.

#### 12.9.7 `sync-selectSeries`

1. Require `socket.data.sync` and a room.
2. Require membership with `role === 1`; otherwise no-op (legacy) or emit `You are either not in the room or the owner!` (target choice). Do not throw.
3. Validate `payload.ID` as a target series UUID. Verify `seriesTable.getOne({ UUID: payload.ID })` exists. Invalid: emit `Series not found!` and ack failure.
4. Update `series_UUID`, clear `entityInfos` and `watchableEntity_UUID` in one write.
5. Emit `sync-selectSeries { ID }` to other room members.
6. Emit `sync-video-change` with `-1,-1,-1,null` to other room members if the client uses that event to clear the local player. Alternatively, make the client clear on `sync-selectSeries`; pick one and test it. The target recommendation is to send the clear event, because it reuses the existing player path.
7. Broadcast `sync-update-rooms` (room-scoped is sufficient; global is legacy).
8. Ack success.

The exact legacy error string for a missing series does not exist; the legacy server never validates. `Series not found!` is a target addition and should be listed as a deliberate validation message.

#### 12.9.8 `sync-promote`

1. Require owner.
2. Find the target member by UUID. Missing: emit the exact `The User you want to promote is not in this room!`, ack failure, and **return**. This fixes S-22.
3. Map every member: target `role = 1`, all others `role = 0`.
4. Persist and broadcast `sync-update-rooms` to all clients.
5. Ack success.

A successful promotion demotes the current owner. The new owner’s client learns from the room update; it must re-evaluate `isOwner` from the room DTO, not from a cached local flag.

#### 12.9.9 `sync-video-change`

1. Require owner and an existing room.
2. Validate the payload:
   - `season`, `episode`, `movie` are integers; each is `-1` or a positive index;
   - exactly one selection shape is valid: a movie (`movie > 0`, season/episode `-1`), an episode (`season > 0`, `episode > 0`, movie `-1`), or clear (all `-1`);
   - `langchange` is boolean; `lang` is a known `Langs`.
3. If clear:
   - persist `entityInfos: null`, `watchableEntity_UUID: null`;
   - broadcast the clear payload to room members (do **not** return before broadcasting; fixes S-14);
   - ack success with `watchableEntityUUID: null`.
4. If selected:
   - resolve the watchable entity with `resolveWatchableEntity` (§12.7);
   - if not found, emit `This selection is not available!` (target validation string), ack failure, and leave the room unchanged;
   - persist `entityInfos` and `watchableEntity_UUID`;
   - broadcast `{ ...payload, watchableEntityUUID }` to room members except the sender;
   - ack success with the UUID.
5. Do not write `series_UUID` here; it was set by `sync-selectSeries`. If `series_UUID` is empty, reject.

Resolve and persist in one transaction if possible.

#### 12.9.10 `sync-video-action`

1. Require owner and an existing room.
2. Validate:
   - `action` is one of `sync-playback`, `sync-skip`, `sync-skipTimeline`;
   - `sync-playback` requires `value` boolean and a finite `time`;
   - skip actions require `value` or `time` to be a finite number (the legacy client puts the absolute seconds in `value`; accept both for compatibility);
   - reject `NaN`, `Infinity`, negative times, or times beyond the media duration if the server knows it. The server does not know the duration; a reasonable upper bound or no upper bound is acceptable. Do not throw on a large number.
3. Broadcast the normalized payload to other room members. Do not persist.
4. Ack success (optional; the action is latency-sensitive, so the client may fire-and-forget).

The player applies:

- `sync-playback`: set `currentTime` to `time` if provided, then play/pause according to `value`.
- `sync-skip`: set `currentTime` to the numeric value/time.
- `sync-skipTimeline`: same as skip, but semantically a timeline seek.

#### 12.9.11 Ownership and role normalization

On every room read, normalize members defensively:

- drop duplicate UUIDs, keeping the first;
- ensure role is `0` or `1`;
- if more than one `role === 1`, keep the first and demote the rest (or use the most recent promotion; define a rule);
- if no owner and members exist, promote the first.

The legacy system only fixes missing owners on leave. The target can normalize on write, but do not silently rewrite rows on every read unless the write path is safe. At minimum, `promote` and `leave` enforce the invariant.

### 12.10 Nuxt 4 SSR socket lifecycle

The target `useSocket.ts` currently uses a module-level singleton and `useState`, and `app.vue` imports `SocketConnection.client.vue`. That is the right direction, but the composable as written is unsafe if called during SSR because the module-level `socket` would be shared by all server requests. Guard it.

#### 12.10.1 Safe composable

```ts
import type {
    ClientToServerEvents,
    ServerToClientEvents,
} from '@cinefinn/types/socket';
import { io, type Socket } from 'socket.io-client';

type AppSocket = Socket<ServerToClientEvents, ClientToServerEvents>;

let socket: AppSocket | null = null;

export function useSocket(): AppSocket {
    if (import.meta.server) {
        throw new Error('useSocket() is client-only; call it from onMounted or a .client component');
    }

    const authStore = useAuthStore();
    const apiURL = useAPIURL();

    if (socket == null) {
        socket = io(apiURL, {
            autoConnect: false,
            reconnection: true,
            reconnectionAttempts: Infinity,
            reconnectionDelay: 1_000,
            reconnectionDelayMax: 5_000,
            timeout: 10_000,
            auth: {
                type: 'client',
                authToken: authStore.authToken,
                uniqueID: getSocketUniqueID(),
            },
        });
    }

    // Keep the handshake token fresh without recreating the socket.
    (socket.io.opts.auth as any).authToken = authStore.authToken;
    (socket.io.opts.auth as any).uniqueID = getSocketUniqueID();

    return socket;
}

export function getSocketUniqueID(): string {
    if (import.meta.server) return '';
    const key = 'cinefinn:socket-unique-id';
    let id = sessionStorage.getItem(key);
    if (!id) {
        id = crypto.randomUUID();
        sessionStorage.setItem(key, id);
    }
    return id;
}

export function socketConnect() {
    if (import.meta.server) return;
    const socket = useSocket();
    if (socket.connected || socket.active) return;
    socket.connect();
}
```

Rules:

- Never store the socket object in Pinia; it is not serializable and would be shared across SSR requests.
- Never call `useSocket()` in `setup()` top-level code that runs on the server. Use `onMounted`, a `.client.vue` component, or an event handler.
- `getSocketUniqueID()` uses `sessionStorage`, so two tabs get different IDs. The target auth handshake requires `uniqueID`. The legacy membership key is still the account UUID, so two tabs remain unable to join the same room; that is a separate decision (D-05/T-10).
- If `authStore.authToken` changes, update `socket.io.opts.auth.authToken` and reconnect only when appropriate. Do not reconnect on the initial empty token before hydration.
- The target `app.vue` already watches `authStore.authToken` and calls `socketConnect()`; keep that logic but guard it with `import.meta.client` and `onMounted`.
- `SocketConnection.client.vue` is client-only and registers global listeners. Keep sync-specific listeners in the sync page/component, not there, so they are removed on unmount and do not run on other routes.

#### 12.10.2 Reconnect and rejoin

Register one reconnect handler in the sync page:

```ts
const onConnect = () => {
    if (currentRoom.value && route.params.code) {
        rejoinCurrentRoom();
    }
};

onMounted(() => {
    socket.on('connect', onConnect);
});

onBeforeUnmount(() => {
    socket.off('connect', onConnect);
});
```

`rejoinCurrentRoom()`:

1. If the room is already current and the socket is connected, emit `sync-join` with the code.
2. Wait for the acknowledgement (3 s timeout).
3. On success, apply the returned detail DTO and restore the player selection.
4. On `You are already in this room!`, treat it as success **only** for the automatic rejoin path; otherwise show the error.
5. On failure, clear the room store, show a toast, and navigate to `/sync`.

Do not register a second global `connect` listener that also calls `socketConnect()`; the existing `SocketConnection` component and `app.vue` already do connection management.

#### 12.10.3 SSR hydration

- The room list and current room are server-fetchable, but the socket is not. Render the list from `$fetch` during SSR if desired, then attach the socket on the client.
- The current room detail can be fetched with `useAsyncData`/`$fetch` on the server for SEO, but `join` is a client action. Do not join during SSR.
- Wrap the player, participant manager, and any `window`/`document`-dependent UI in `<ClientOnly>`.
- The target `ExtendedVideo.vue` currently evaluates `ref(window.innerWidth)` at setup time. That throws during SSR if the component is server-rendered. Either:
  - wrap it in `<ClientOnly>` on the sync page, or
  - move `window.innerWidth` into `onMounted` and default to `0`.
  Do both if the watch page also renders it on the server; verify the existing watch page behavior.
- Do not render a “connected” badge during SSR without a mounted flag; hydration would mismatch. Use `const mounted = ref(false); onMounted(() => mounted.value = true)`.

### 12.11 Nuxt sync store

Create `app/stores/sync.store.ts`. It mirrors the legacy store’s responsibilities but uses the target socket and `$fetch`.

```ts
import { defineStore } from 'pinia';
import type {
    SyncRoomDetailDTO,
    SyncRoomListItemDTO,
    SyncMessage,
} from '@cinefinn/types/socket';

export const useSyncStore = defineStore('sync', {
    state: () => ({
        loading: false,
        roomList: [] as SyncRoomListItemDTO[],
        currentRoomID: '-1',
        pendingCode: '' as string,
        lastError: '' as string,
    }),

    getters: {
        currentRoom(state): SyncRoomDetailDTO | null {
            return (
                (state.roomList.find((r) => r.ID === state.currentRoomID) as
                    | SyncRoomDetailDTO
                    | undefined) ?? null
            );
        },
        isOwner(): boolean {
            const auth = useAuthStore();
            const room = this.currentRoom;
            if (!room || !auth.user?.UUID) return false;
            return room.members.some(
                (m) => m.UUID === auth.user.UUID && m.role === 1,
            );
        },
    },

    actions: {
        async loadRooms() {
            this.loading = true;
            try {
                const rooms = await $fetch<SyncRoomListItemDTO[]>(
                    `${useAPIURL()}/room`,
                    {
                        headers: { 'auth-token': useAuthStore().authToken },
                    },
                );
                this.roomList = rooms;
            } catch (err: any) {
                this.lastError = err?.data?.message || 'Could not load rooms';
            } finally {
                this.loading = false;
            }
        },

        async loadRoomInfo(code = this.currentRoomID) {
            if (!code || code === '-1') return null;
            const room = await $fetch<SyncRoomDetailDTO>(
                `${useAPIURL()}/room/${encodeURIComponent(code)}`,
                {
                    headers: { 'auth-token': useAuthStore().authToken },
                },
            );
            // Insert if absent; replace if present. This fixes C-03.
            const index = this.roomList.findIndex((r) => r.ID === room.ID);
            if (index === -1) this.roomList.push(room);
            else this.roomList[index] = room;
            return room;
        },

        async createRoom() {
            const code = String(Math.round(Math.random() * 10_000));
            this.pendingCode = code;
            this.lastError = '';

            const socket = useSocket();
            const result = await socket
                .timeout(3_000)
                .emitWithAck('sync-create', { ID: code });

            if (!result.ok) {
                this.pendingCode = '';
                this.lastError = result.message || 'Could not create room';
                return null;
            }

            this.currentRoomID = code;
            await this.loadRooms();
            if (result.data) this.roomList.push(result.data);
            await this.loadRoomInfo(code);
            await useRouter().push(`/sync/${code}`);
            return result.data;
        },

        async joinRoom(code: string) {
            const normalized = code.trim();
            if (!/^\d{1,5}$/.test(normalized)) {
                this.lastError = 'Invalid Room ID!';
                return false;
            }

            await this.loadRoomInfo(normalized); // validate before join
            const result = await useSocket()
                .timeout(3_000)
                .emitWithAck('sync-join', { ID: normalized });

            if (!result.ok) {
                this.lastError = result.message || 'Could not join room';
                return false;
            }

            this.currentRoomID = normalized;
            if (result.data) {
                const index = this.roomList.findIndex((r) => r.ID === normalized);
                if (index === -1) this.roomList.push(result.data);
                else this.roomList[index] = result.data;
            }
            await useRouter().push(`/sync/${normalized}`);
            return true;
        },

        async leaveRoom() {
            if (this.currentRoomID === '-1') return;
            const code = this.currentRoomID;
            try {
                await useSocket()
                    .timeout(3_000)
                    .emitWithAck('sync-leave', { ID: code });
            } finally {
                this.$reset();
                await this.loadRooms();
                await useRouter().push('/sync');
            }
        },

        async promote(userUUID: string) {
            const result = await useSocket()
                .timeout(3_000)
                .emitWithAck('sync-promote', { userUUID });
            if (!result.ok) {
                this.lastError = result.message || 'Could not promote user';
                return false;
            }
            await this.loadRoomInfo();
            return true;
        },

        async selectSeries(seriesUUID: string) {
            const result = await useSocket()
                .timeout(3_000)
                .emitWithAck('sync-selectSeries', { ID: seriesUUID });
            if (!result.ok) {
                this.lastError = result.message || 'Could not select series';
                return false;
            }
            await this.loadRoomInfo();
            return true;
        },
    },
});
```

Notes:

- `emitWithAck` returns a Promise only if the server calls the callback. The server must always call the optional ack on every path, including errors. If a legacy server is still running during migration, the 3 s timeout rejects; catch it and show a clear “server did not acknowledge” message rather than hanging.
- `loadRoomInfo` should not redirect on background refresh failures. Only `joinRoom`/route entry should redirect. This fixes C-08.
- `roomList` is typed with the list DTO but holds detail objects after `loadRoomInfo`; that is safe because detail is a superset. If strict typing is desired, keep separate `list` and `currentRoom` state.
- The store does not listen to socket events. The sync page subscribes to `sync-update-rooms`, `sync-message`, `sync-selectSeries`, `sync-video-change`, and `sync-video-action`, and calls store actions. If a global listener updates the store, remember to remove it.

### 12.12 Nuxt pages and components

Suggested structure:

```text
app/pages/sync/index.vue          // room list, create, join
app/pages/sync/[code].vue         // room page; auth middleware; joins on mount
app/components/Sync/RoomCard.vue  // room card
app/components/Sync/SyncPlayer.vue// optional wrapper around ExtendedVideo + events
app/stores/sync.store.ts
```

`app/pages/sync/[code].vue`:

```ts
// app/pages/sync/[code].vue
definePageMeta({
    middleware: 'auth',
});

const route = useRoute();
const syncStore = useSyncStore();
const authStore = useAuthStore();
const indexStore = useIndexStore();
const playerRef = ref<InstanceType<typeof ExtendedVideo> | null>(null);

let socket: ReturnType<typeof useSocket>;

const code = computed(() => String(route.params.code));

onMounted(async () => {
    // useSocket() is client-only; never call it during SSR setup.
    socket = useSocket();
    socket.on('sync-update-rooms', onRoomsUpdate);
    socket.on('sync-message', onMessage);
    socket.on('sync-selectSeries', onSelectSeries);
    socket.on('sync-video-change', onVideoChange);
    socket.on('sync-video-action', onVideoAction);
    socket.on('sync-video-info', onHeadsupRequest);

    await syncStore.loadRoomInfo(code.value);
    await syncStore.joinRoom(code.value);
});

onBeforeUnmount(() => {
    socket?.off('sync-update-rooms', onRoomsUpdate);
    socket?.off('sync-message', onMessage);
    socket?.off('sync-selectSeries', onSelectSeries);
    socket?.off('sync-video-change', onVideoChange);
    socket?.off('sync-video-action', onVideoAction);
    socket?.off('sync-video-info', onHeadsupRequest);
});
```

Rules:

- Always pass the exact handler reference to `off`. The legacy `off('event')` removes every listener for that event on the singleton socket (C-26).
- Do not register listeners in a module-level scope. They must be scoped to the page/component.
- `onRoomsUpdate` should call `syncStore.loadRooms()` and, if `currentRoomID !== '-1'`, `loadRoomInfo()`. Debounce/coalesce bursts (legacy fires many updates per action).
- `onMessage` shows a toast with `message`. On `type:'error'`, also refresh the room detail if the error could be a stale membership.
- `onSelectSeries`:
  - if owner, ignore (own action already applied);
  - if viewer, load the detailed series for the new UUID, set `indexStore.setSelectedWatchableEntityUUID(null)`, then clear the local player. Do not call the owner-only `handleVideoChange`.
- `onVideoChange`:
  - if `watchableEntityUUID` is present (target), call `indexStore.setSelectedWatchableEntityUUID` or `setSelectedWatchableEntity` directly; otherwise resolve coordinates from the loaded detailed series.
  - apply the player trigger after metadata is ready. Do not rely on arbitrary `setTimeout` delays; wait for `loadedmetadata` or a player-ready promise.
- `onVideoAction` calls `playerRef.value?.trigger(action, value, time ?? 0)` guarded by `canPlay`/readyState. Catch play rejection and show a “click to enable sound/play” prompt.
- `onHeadsupRequest(ack)` responds only if `syncStore.isOwner` and the player exists. The server already selected this socket as owner, but the local flag is a useful guard. Always call `ack` exactly once.
- On route code change, leave the old room and join the new one. `onBeforeUnmount` is not enough because Vue may reuse the page component for a param-only change. Use `watch(() => route.params.code, ...)`.
- Call `syncStore.leaveRoom()` when leaving the sync area entirely, not from `onBeforeUnmount` if the component is reused for `/sync/A` → `/sync/B`. A route-level guard or a `watch` that distinguishes “same page, different code” from “left the page” avoids leaving the new room immediately after joining it.

`app/pages/sync/index.vue`:

- On mount, `syncStore.loadRooms()`.
- Create button calls `createRoom()`; disable while pending.
- Join input trims and validates; calls `joinRoom(code)`.
- Room cards show code, member count/names, relative creation time, and a “Join” button. Use `new Date(room.created_at)`; do not assume a string.
- Show a connection indicator from `socket.connected`; listen to `connect`/`disconnect` and clean up.
- If the user is already in a room, either hide create/join or offer “Return to room”. The legacy store had no such guard; a simple guard prevents accidental room switching.

### 12.13 Player and watch-progress mapping

The target `ExtendedVideo.vue` exposes `videoData`, `videoLoading`, and `trigger(action, value, time)`, and accepts an `events` object. Reuse that contract.

```vue
<ClientOnly>
  <ExtendedVideo
    ref="playerRef"
    :video-src="videoSrc"
    :in-sync-room="true"
    :can-play="syncStore.isOwner"
    :switch-to="switchTo"
    :send-video-time-update="sendVideoTimeUpdate"
    :events="{
      playback: deepPlayback,
      skip: deepSkip,
      skipTimeline: deepSkipTimeline,
    }"
  />
</ClientOnly>
```

Define `videoDebug = ref(false)`, a `switchTo` function (owner-only; viewers can pass a no-op), and a `playerRef` typed as the exposed `ExtendedVideo` instance. The target `ExtendedVideo` requires both `switchTo` and `sendVideoTimeUpdate` props even when the sync page does not expose next/previous controls.

`deepPlayback(state, time)`:

```ts
const deepPlayback = (state: boolean, time: number) => {
    if (!syncStore.isOwner) return;
    useSocket().emit('sync-video-action', {
        action: 'sync-playback',
        value: state,
        time,
    });
};
```

`deepSkip(time)` and `deepSkipTimeline(time)`:

```ts
const deepSkip = (time: number) => {
    if (!syncStore.isOwner) return;
    useSocket().emit('sync-video-action', {
        action: 'sync-skip',
        value: time,
    });
};

const deepSkipTimeline = (time: number) => {
    if (!syncStore.isOwner) return;
    useSocket().emit('sync-video-action', {
        action: 'sync-skipTimeline',
        value: time,
    });
};
```

`sendVideoTimeUpdate(time)`:

```ts
const sendVideoTimeUpdate = (time: number) => {
    if (!Number.isFinite(time) || time < 0) return;
    const watchableUUID =
        syncStore.currentRoom?.watchableEntityUUID ||
        indexStore.selectedWatchableEntity?.UUID;
    if (!watchableUUID) return;

    if (useSocket().connected) {
        useSocket().emit('updateTime', { watchableUUID, time });
    } else {
        // Optional REST fallback; target route accepts both GET and POST.
        $fetch(
            `${useAPIURL()}/watch/updateTime/${watchableUUID}/${Math.round(time)}`,
            {
                method: 'POST',
                headers: { 'auth-token': authStore.authToken },
            },
        ).catch(() => {});
    }
};
```

This is D-16: the room stores the watchable entity UUID, and the player uses it. Never use `route.query.id`; the sync route has `params.code`, not an `id` query.

`videoSrc`:

```ts
const videoSrc = computed(() => {
    const uuid = syncStore.currentRoom?.watchableEntityUUID;
    if (!uuid) return '';
    return `${useAPIURL()}/video/${uuid}?auth-token=${encodeURIComponent(
        authStore.authToken,
    )}&debug=${videoDebug.value}`;
});
```

Do not append `subsystem` manually; the target video route reads `watchableEntity.subID` from the database. If the entity is remote, the route proxies/streams through its subsystem.

Applying selection:

```ts
async function applyRoomSelection(room: SyncRoomDetailDTO) {
    if (!room.seriesID) {
        indexStore.setSelectedWatchableEntityUUID(null);
        return;
    }

    await indexStore.loadDetailedSeasonInfo(room.seriesID);

    if (room.watchableEntityUUID) {
        const entity = findWatchableEntityByUUID(room.watchableEntityUUID); // from detailed seasons/movies
        if (entity) {
            indexStore.setSelectedWatchableEntity(entity);
            return;
        }
    }

    if (room.entityInfos) {
        const entityUUID = resolveEntityUUIDFromInfos(room.entityInfos);
        indexStore.setSelectedWatchableEntityUUID(
            entityUUID,
            room.entityInfos.lang,
        );
    }
}
```

`resolveEntityUUIDFromInfos` uses the detailed series:

- movie: `detailedMovies.find(m => m.movie_IDX === infos.movie)`;
- episode: `detailedSeasons.flatMap(s => s.episodes).find(e => e.season_IDX === infos.season && e.episode_IDX === infos.episode)`;
- no selection: `null`.

Prefer the server’s `watchableEntityUUID`; the coordinate resolver is only for legacy payloads.

Heads-up on viewer join:

1. After the player is mounted and `videoLoading` is false (or `readyState >= 1`), call `GET /room/:code/headsup`.
2. On success, `playerRef.value?.trigger('sync-playback', snapshot.isPlaying, snapshot.currentTime)`.
3. If the request fails with “Owner connection currently not available” or timeout, show a non-blocking message and leave the player paused. Do not retry in an unbounded loop.
4. Cancel the wait on unmount and on room change. Store the timeout/interval handle and clear it.

### 12.14 Auth, routing, and beta gate

- Put sync routes behind the target `auth` middleware. The legacy feature was login-only. `may-auth` is for pages that also work logged out; sync is not one of them.
- The legacy beta gate is client-only (`Sync.vue` checks `settings.experimental`). The target can keep the same UI gate, but the REST/socket endpoints must still authorize. If the product wants beta-only enforcement server-side, add a settings/permission check in a dedicated middleware; otherwise document that the gate is cosmetic.
- `authStore.authenticate()` is called by the middleware; the socket uses the token after hydration. Do not connect the socket before the token is available. The existing `app.vue` watcher is a reasonable place, guarded by `import.meta.client`.
- On logout:
  - leave the sync room before clearing the token, or let the disconnect cleanup remove the member;
  - clear sync store state;
  - disconnect the socket.
  The target `authStore.logout()` currently resets auth/index stores; add `useSyncStore().$reset()` and a `leaveRoom()` attempt before logout if the user is in a room.
- On `connect_error`:
  - if the message is authentication-related, clear the auth state and redirect to login;
  - otherwise show a reconnecting state. Do not assume `socket.auth.type` exists; use optional chaining and the configured handshake.
- On `disconnect`, show a “reconnecting” overlay in the sync room. Disable owner controls while disconnected. Do not optimistically mutate room membership.

### 12.15 Errors, toasts, and logging

- Server: use the `HTTPException`/`app.onError` envelope from §12.8.1 for REST. Socket handlers emit `sync-message` with `type:'error'` and a human-readable message. Always call the optional ack even on error.
- Client: read `error.data?.message || error.message` from `$fetch` errors; read `sync-message.message` for socket errors. Do not assume `error.response.data.error.message` (legacy).
- Logging: log `event`, `user.UUID`, `username`, `room.code`, and a request ID if available. Never log `auth-token`, the full `socket.data.auth`, or member UUID lists at info level. The legacy `Performing Room Headsup` log included the full auth object; do not copy it.
- Rate/latency: heads-up can hold a request for 15 s. Add a per-user/per-room in-flight guard to avoid duplicate requests; return the existing promise or a 429. This is operational hardening, not a UX feature.

### 12.16 Implementation order

1. **Types**: add `SyncRoomEntityInfos`, stored member type, DTOs, event payloads, and `SocketData.sync` to `packages/Types`.
2. **Database**: add `code`, `watchableEntity_UUID`, `entityInfos`; change `members` to native JSON; add the unique index; keep `timestamps`.
3. **Mappers**: implement `normalizeRoomCode`, `roomToListItemDTO`, `roomToDetailDTO`, `timestampMs`, and member normalization.
4. **REST**: add `routes/room.ts` with list/detail/headsup; mount `/room`; add `app.onError`.
5. **Socket module**: add `sync.socket.ts` with helpers and handlers; call `initializeSyncSocket` from `client.socket.ts`; extend the event maps.
6. **Heads-up**: implement the owner snapshot request with ack/timeout; add the owner client handler.
7. **Nuxt socket**: guard `useSocket`, add a stable `uniqueID`, and keep all calls client-only.
8. **Store**: add `sync.store.ts` with ack-based create/join/leave/promote, null-safe `currentRoom`, and insert-or-replace `loadRoomInfo`.
9. **Pages**: add `/sync` and `/sync/[code]`; scope listeners; handle route changes and unmount; wrap the player in `<ClientOnly>`.
10. **Player**: bind `videoSrc` from `watchableEntityUUID`; wire `events`; fix `skipTimeline`; fix `sendVideoTimeUpdate`.
11. **Reconnect**: rejoin once on `connect`; reset/redirect on failure; clear timers.
12. **Auth/lifecycle**: logout cleanup, connect_error handling, reconnecting UI, beta gate decision.
13. **Verification**: run the §10 matrix, then the target-specific checks in §10.12 and the checklist below.

### 12.17 Porting checklist

Use this as a code-review checklist. Every unchecked item is a likely parity or SSR bug.

**Server**

- [ ] `syncRooms` has a UUID PK, unique `code`, `series_UUID`, nullable `watchableEntity_UUID`, nullable JSON `entityInfos`, native JSON `members`, and timestamps.
- [ ] `normalizeRoomCode` rejects partial/non-numeric/out-of-range codes; `0` is valid and listable.
- [ ] `GET /room` omits `entityInfos` and `watchableEntityUUID`.
- [ ] `GET /room/:code` includes `entityInfos` and `watchableEntityUUID`.
- [ ] `GET /room/:code/headsup` checks room/member/role and returns `{ currentTime, isPlaying }`.
- [ ] `app.onError` returns `{ message, error: { message } }` with a real status.
- [ ] All routes use `authMiddleware`.
- [ ] `initializeSyncSocket` is called once per client connection; no second `type:'client'` registry entry.
- [ ] Create checks uniqueness both before insert and via the unique index.
- [ ] Create/join set `socket.data.sync` only after the DB write.
- [ ] Leave/disconnect clears `socket.data.sync` on every path and is idempotent.
- [ ] Missing room/member/owner paths emit the exact legacy strings or the documented target strings; no `TypeError`.
- [ ] Promote validates the target and returns before writing on failure.
- [ ] Owner leave promotes exactly one remaining member; last leave deletes the room.
- [ ] Selection writes `entityInfos` + `watchableEntity_UUID` atomically; clear broadcasts.
- [ ] `sync-video-action` validates the union and numeric shapes.
- [ ] Heads-up selects one owner socket and uses ack with a 15 s timeout; no `removeAllListeners`.
- [ ] Broadcast filters use `s.data.auth.type`, `s.data.sync?.code`, and strict string comparison.
- [ ] No auth token in logs.
- [ ] Member updates use a transaction/row lock or a documented safe merge.

**Client**

- [ ] `useSocket` throws/no-ops on the server; socket is never created during SSR.
- [ ] `uniqueID` is stable per tab and present in the handshake.
- [ ] Socket connection starts only after auth hydration.
- [ ] Pinia stores contain no socket object.
- [ ] Create/join wait for an ack before navigating; failures do not change the route.
- [ ] `loadRoomInfo` inserts missing rooms and does not redirect on background refresh errors.
- [ ] `currentRoom` is `null`-safe; `isOwner` derives from the room DTO + auth UUID.
- [ ] Sync listeners are registered on mount and removed with the exact handler reference on unmount.
- [ ] Route param changes leave/join the correct room; timers are cleared.
- [ ] The player is wrapped in `<ClientOnly>` or has no `window` access during setup.
- [ ] Viewer selection uses `setSelectedWatchableEntityUUID`/`setSelectedWatchableEntity`, not the owner-only `handleVideoChange`.
- [ ] `videoSrc` uses `/video/<watchableEntityUUID>` and the auth token.
- [ ] `sendVideoTimeUpdate` uses the watchable entity UUID.
- [ ] Timeline seeks emit `sync-skipTimeline`; the viewer handles both skip variants.
- [ ] Heads-up applies only after player readiness and is cancelled on unmount.
- [ ] Reconnect rejoins once or resets the room UI.
- [ ] Logout leaves the room and clears sync state.
- [ ] Errors read `message`/`error.message` and never assume the Express shape.

### 12.18 Target-specific acceptance additions

Add these to §10.12 when running the port:

| ID | Test | Expected |
|---|---|---|
| SSR-01 | Request `/sync` and `/sync/1234` with SSR enabled | No `window`/`sessionStorage` error; HTML renders; socket is not created on the server. |
| SSR-02 | Open the page in two tabs with the same account | Separate `uniqueID`s; membership by account UUID still rejects the second tab. |
| SSR-03 | Hydrate the room page with a preloaded room | No hydration mismatch; player appears only after mount. |
| SSR-04 | Navigate from `/sync/1` to `/sync/2` | Old room left, new room joined once, listeners not duplicated. |
| SSR-05 | Reconnect the network while in a room | One rejoin, room detail restored, no duplicate member, controls re-enabled. |
| SSR-06 | Server restarts with a persisted room | Client shows a disconnected/reconnecting state; after restart, rejoin either restores the room or redirects cleanly. |
| SSR-07 | Logout while in a room | Member removed (or room deleted), sync store reset, no stray timers. |
| SSR-08 | `GET /room` without token | Stable 401 JSON; Nuxt interceptor clears auth and redirects. |
| SSR-09 | Heads-up with two viewers requesting simultaneously | Both get independent snapshots; no listener removal/race. |
| SSR-10 | Owner changes series | Viewer clears old selection/player before the next video change. |
| SSR-11 | Room code `0` | Listed, joinable, detail works. |
| SSR-12 | `GET /room/12abc` | 400/404; never resolves room 12. |

### 12.19 Common porting mistakes

| Mistake | Consequence | Correct approach |
|---|---|---|
| Copying `socket.auth`/`socket.sync` from legacy | `undefined` auth/state; filters never match. | `socket.data.auth`, `socket.data.sync`. |
| Copying `s.auth` from remote sockets | Remote sockets do not expose legacy auth. | `s.data.auth`. |
| Registering `sync.socket` as another `type:'client'` meta | Overwrites the client socket consumer. | Call `initializeSyncSocket` from the existing connection function. |
| Keeping `members` as a JSON string in the target table | Double encoding; `.find` fails. | Native JSON array + DTO mapper. |
| Using `parseInt` for room lookup | `/room/12abc` resolves 12. | `normalizeRoomCode` + exact `code` lookup. |
| Assigning `socket.data.sync` before validation | Failed create/join leaves a ghost room identity. | Assign after write; clear on failure. |
| `await`-less uniqueness check | Duplicate rooms. | `await` + unique index. |
| Calling `useSocket()` in SSR setup | Cross-request socket leak/hydration failure. | `import.meta.client`, `onMounted`, `.client.vue`. |
| Storing the socket in Pinia | SSR serialization/leak. | Module-level client-only singleton. |
| `socket.off('event')` | Removes other components’ listeners. | `socket.off('event', handler)`. |
| `route.query.id` for watch progress | Writes nothing on `/sync/:code`. | `watchableEntity.UUID`. |
| Rendering `ExtendedVideo` on the server | `window is not defined`. | `<ClientOnly>` or move `window` access. |
| Assuming the old error body | `undefined` toasts. | `message`/`error.message` envelope. |
| Global `sync-update-rooms` for selection changes | Extra refreshes/leakage. | Room-scoped for selection/actions; global for membership/create/delete. |
| Removing all `sync-video-info` listeners | Concurrent heads-up failure. | Ack on the specific request. |

---

## 13. Appendices

### 13.1 Source and revision map

| Item | Value |
|---|---|
| Legacy source root | `/home/opencode-shenanigans/CineFinn` |
| Legacy revision inspected | `dec76454` |
| Legacy server | `CineFinnServer-TS-Rewrite/` (Express 4 + Socket.IO 4 + `@jodu555/mysqlapi`) |
| Legacy client | `vite-ts-vue-client/` (Vue 3 SPA + Pinia + Vue Router + Vite) |
| Target architecture | `/tmp/opencode/CineFinnV2`, branch `origin/v2` at `d672399f` |
| Target server | `apps/CineFinnServer` (Hono 4 + `@hono/node-server` + Socket.IO 4) |
| Target client | `apps/CineFinnClientNuxt` (Nuxt 4 + Vue 3 + Pinia + SSR) |
| Legacy sync handlers | `CineFinnServer-TS-Rewrite/src/sockets/sync.socket.ts` |
| Legacy room REST | `CineFinnServer-TS-Rewrite/src/routes/room.ts` |
| Legacy room helpers | `CineFinnServer-TS-Rewrite/src/utils/room.utils.ts` |
| Legacy socket auth/init | `CineFinnServer-TS-Rewrite/src/sockets/index.ts` |
| Legacy client socket | `vite-ts-vue-client/src/utils/socket.ts` |
| Legacy sync store | `vite-ts-vue-client/src/stores/sync.store.ts` |
| Legacy sync views | `vite-ts-vue-client/src/views/Sync/{Sync.vue,SyncList.vue,SyncRoom.vue}` |
| Legacy room card | `vite-ts-vue-client/src/components/Sync/RoomCard.vue` |
| Legacy player | `vite-ts-vue-client/src/components/Watch/ExtendedVideo.vue` |
| Legacy watch store | `vite-ts-vue-client/src/stores/watch.store.ts` |
| Target socket setup | `apps/CineFinnServer/src/sockets/index.ts` |
| Target client socket | `apps/CineFinnServer/src/sockets/client.socket.ts` |
| Target auth middleware | `apps/CineFinnServer/src/middleware/auth.ts` |
| Target database | `apps/CineFinnServer/src/database.ts` |
| Target shared types | `packages/Types/src/models/system.ts`, `packages/Types/src/socket/events.ts` |
| Target Nuxt socket | `apps/CineFinnClientNuxt/app/composables/useSocket.ts` |
| Target Nuxt player | `apps/CineFinnClientNuxt/app/components/ExtendedVideo.vue` |

### 13.2 Socket event quick reference

| Event | Direction | Payload | Persists | Broadcast target |
|---|---|---|---|---|
| `sync-create` | C→S | `{ ID: string }`, optional ack | inserts room + owner | `sync-message` to sender; `sync-update-rooms` to others/all |
| `sync-join` | C→S | `{ ID: string }`, optional ack | appends viewer | `sync-update-rooms` to all clients |
| `sync-leave` | C→S | `{ ID: string }`, optional ack | removes member; deletes room if empty; promotes if needed | `sync-update-rooms` to all clients |
| `sync-selectSeries` | C→S | `{ ID: string }`, optional ack | `series_UUID`, clears entity | `sync-selectSeries` + clear to room; `sync-update-rooms` |
| `sync-promote` | C→S | `{ userUUID: string }`, optional ack | role swap | `sync-update-rooms` to all clients |
| `sync-video-change` | C→S | `{ season, episode, movie, langchange, lang }`, optional ack | `entityInfos`, `watchableEntity_UUID` | `sync-video-change` to room |
| `sync-video-action` | C→S | `{ action, value, time? }`, optional ack | no | `sync-video-action` to room |
| `sync-video-info` | S→C | ack callback | no | owner socket only |
| `sync-message` | S→C | `{ type:'success'\|'error', message }` | no | sender or room |
| `sync-update-rooms` | S→C | none | no | all client sockets (membership changes) |
| `sync-selectSeries` | S→C | `{ ID: string }` | no | room, except sender |
| `sync-video-change` | S→C | `{ ..., watchableEntityUUID? }` | no | room, except sender |
| `sync-video-action` | S→C | `{ action, value, time? }` | no | room, except sender |

Direction is from the perspective of the server: C→S is `ClientToServerEvents`, S→C is `ServerToClientEvents`.

### 13.3 REST quick reference

| Method | Path | Auth | Success | Notes |
|---|---|---|---|---|
| `GET` | `/room` | token | `200` `SyncRoomListItemDTO[]` | Omits `entityInfos`/`watchableEntityUUID`; includes every valid code, including `0`. |
| `GET` | `/room/:code` | token | `200` `SyncRoomDetailDTO` | Includes both selection fields. Strict code lookup. |
| `GET` | `/room/:code/headsup` | token | `200` `{ currentTime:number, isPlaying:boolean }` | Requester must be a viewer (`role 0`). Owner must have a live socket. |

Target statuses:

| Case | Status | Body message |
|---|---|---|
| Missing/invalid token | `401` | `Missing auth-token in headers` / `Invalid auth-token` |
| Invalid room code | `400` | `Invalid Room ID!` |
| Room missing | `404` | `Room not found!` |
| Heads-up requester not a viewer | `403` | `You are either not in the room or the owner!` |
| No owner socket | `503` | `Owner connection currently not available!` |
| Owner did not answer | `504` | `No response from rooms owner!` |
| Unhandled error | `500` | `Internal server error` |

Every error body is:

```json
{
  "message": "Room not found!",
  "error": { "message": "Room not found!" }
}
```

The duplicated `message`/`error.message` shape is intentional for migration; see §12.8.1.

### 13.4 Error and message strings

Legacy strings that must be preserved for strict parity:

| Context | String |
|---|---|
| Duplicate create (intended) | `The Room ID is already occupied, please try again!` |
| Create success | `Room with ID ${ID} successfully created!` |
| Missing room | `The Room ID does not exist!` |
| Duplicate join | `You are already in this room!` |
| Leave mismatch | `You tried to leave a room that your ID is not enlisted in` |
| Promote target missing | `The User you want to promote is not in this room!` |
| REST room missing | `Room not found!` |
| Heads-up requester not viewer/owner | `You are either not in the room or the owner!` |
| No owner socket | `Owner connection currently not available!` |
| Heads-up timeout | `No response from rooms owner!` |
| Socket auth failure | `Authentication error` |

Target-only validation strings (documented deviations):

| Context | String |
|---|---|
| Invalid room code | `Invalid Room ID!` |
| Unknown series on selection | `Series not found!` |
| Unknown coordinates/language | `This selection is not available!` |
| Unhandled socket handler | `Internal sync error` |
| Invalid owner snapshot | `Invalid owner snapshot` (logged; HTTP becomes the timeout message) |

Do not silently change the legacy grammar; clients and tests may compare strings.

### 13.5 SQL migration sketch

This is MySQL-flavoured and written for the target `mysqlapi` schema. Adjust timestamp types to match the library; the application only requires numeric millisecond values in the DTO.

```sql
CREATE TABLE IF NOT EXISTS `syncRooms` (
    `UUID` VARCHAR(40) NOT NULL,
    `code` VARCHAR(16) NOT NULL,
    `series_UUID` VARCHAR(40) NOT NULL DEFAULT '',
    `watchableEntity_UUID` VARCHAR(40) NULL,
    `entityInfos` JSON NULL,
    `members` JSON NOT NULL,
    `created_at` BIGINT NOT NULL,
    `updated_at` BIGINT NOT NULL,
    PRIMARY KEY (`UUID`),
    UNIQUE KEY `ux_syncRooms_code` (`code`),
    KEY `idx_syncRooms_series` (`series_UUID`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
```

If the target's `timestamps: true` creates `TIMESTAMP`/`DATETIME` columns, keep them and convert at the DTO boundary:

```sql
-- Do not add duplicate created_at/updated_at columns; inspect the generated table first.
SHOW CREATE TABLE `syncRooms`;
```

Migration from legacy data (only if legacy rows must be preserved):

1. Add a `code` value equal to the legacy `ID`.
2. Map legacy `seriesID` to the target series UUID. If no mapping exists, store `''` and leave the room unusable until the owner reselects. Do not invent a UUID.
3. Parse legacy `entityInfos` JSON and store it in the new JSON column.
4. Resolve `watchableEntity_UUID` from the coordinates/language; if resolution fails, store `NULL`.
5. Convert legacy `members` JSON text to native JSON and rename `name` to `username` inside the stored objects.
6. Preserve `created_at` as milliseconds.
7. Deduplicate codes before adding the unique index. Decide which duplicate row survives and log the rest; there is no safe automatic merge of members.

### 13.6 Wire examples

Create:

```json
{ "ID": "4281" }
```

Success message:

```json
{ "type": "success", "message": "Room with ID 4281 successfully created!" }
```

Room list item:

```json
{
  "ID": "4281",
  "seriesID": "5f0c2a0e-...",
  "members": [
    { "UUID": "9a1c...", "name": "owner", "role": 1 },
    { "UUID": "b7e2...", "name": "viewer", "role": 0 }
  ],
  "created_at": 1780000000000
}
```

Room detail:

```json
{
  "ID": "4281",
  "seriesID": "5f0c2a0e-...",
  "entityInfos": { "season": 1, "episode": 12, "movie": -1, "lang": "GerDub" },
  "watchableEntityUUID": "WE-...",
  "members": [
    { "UUID": "9a1c...", "name": "owner", "role": 1 },
    { "UUID": "b7e2...", "name": "viewer", "role": 0 }
  ],
  "created_at": 1780000000000
}
```

Playback:

```json
{ "action": "sync-playback", "value": true, "time": 123.45 }
{ "action": "sync-skip", "value": 130.0 }
{ "action": "sync-skipTimeline", "value": 900.0 }
```

Entity change:

```json
{
  "season": 1,
  "episode": 12,
  "movie": -1,
  "langchange": false,
  "lang": "GerDub",
  "watchableEntityUUID": "WE-..."
}
```

The last field is additive for the target client; the legacy payload omits it.

Heads-up response:

```json
{ "currentTime": 123.45, "isPlaying": true }
```

### 13.7 Legacy-to-target behavior differences at a glance

| Behavior | Legacy | Target |
|---|---|---|
| Room identity | `ID` only, no PK/unique index | `UUID` PK + unique `code`; `ID` is the code |
| Series identity | legacy crawler ID string | target series UUID |
| Entity identity | coordinates + language | coordinates + language + resolved `watchableEntity_UUID` |
| Members storage | JSON text | native JSON |
| Member field | `name` | stored `username`, DTO `name` |
| Create uniqueness | broken/no-op check | awaited check + unique index |
| Socket state | set before validation | set after successful write |
| Missing room on leave | stale `socket.sync` | cleared |
| Owner check for non-member | throws | no-op/defined error |
| Promote missing target | leaves no owner | returns error, no write |
| Series change | keeps old entity | clears entity atomically |
| Clear selection | no broadcast | broadcast |
| Playback actions | unvalidated | validated union/shape |
| Heads-up | event listener, no correlation | ack + 15 s timeout |
| REST errors | generic 500, production body lacks `error.message` | stable envelope with real status |
| Room code 0 | hidden from list | listed |
| Partial code `/12abc` | resolves 12 | rejected |
| Reconnect | no rejoin | one rejoin or reset |
| Watch progress | writes nothing on sync route | writes `watchableEntityUUID` |
| Timeline seek | emits `sync-skip` | emits `sync-skipTimeline`; viewer accepts both |
| Logs | include auth/token | no tokens |

### 13.8 Glossary

| Term | Meaning |
|---|---|
| **Account UUID** | `Account.UUID` from the target auth system; the stable membership key. |
| **Room code** | Short public numeric string (`0`–`10000`) used in URLs and events; stored in `syncRooms.code`. |
| **Room UUID** | Internal `syncRooms.UUID` primary key; not normally exposed. |
| **Member** | Stored `{ UUID, username, role }`; DTO `{ UUID, name, role }`. |
| **Owner** | Member with `role = 1`; exactly one by invariant. |
| **Viewer** | Member with `role = 0`. |
| **Series UUID** | Target `Series.UUID`; stored as `series_UUID` and sent as `seriesID`. |
| **Watchable entity** | Target `WatchableEntity` row for one language/source of an episode or movie; has `UUID`, `watchable_UUID`, `lang`, `subID`, `filePath`, `runtime`. |
| **Entity infos** | `{ season, episode, movie, lang }`; movie is 1-based, movie selection uses `season=-1, episode=-1`, episode selection uses `movie=-1`. |
| **Clear selection** | `{ season:-1, episode:-1, movie:-1, ... }` with no watchable entity. |
| **Heads-up** | Viewer HTTP request that asks the owner’s live player for `{ currentTime, isPlaying }`. |
| **Playback action** | `sync-playback`, `sync-skip`, or `sync-skipTimeline` relayed to room members. |
| **Room update** | `sync-update-rooms`; instructs clients to re-fetch the list/detail. |
| **Rejoin** | Client-initiated `sync-join` after a reconnect to restore room membership. |
| **SSR** | Nuxt server-side rendering; no browser socket may be created there. |

### 13.9 Assumptions to confirm in the target repository

These are implementation assumptions, not product decisions. Confirm them before coding; if any is false, adjust the mapper rather than the wire contract.

1. **Movie index base.** The current import writes `movie_IDX` starting at 1. If that changes, update `resolveWatchableEntity`; keep the wire `movie` 1-based.
2. **Episode indexes.** `season_IDX`/`episode_IDX` correspond to the source’s displayed season/episode numbers. Confirm with a real imported series before trusting the direct mapping.
3. **Timestamp types.** `timestamps: true` may create numeric or SQL timestamp columns. The DTO must normalize either to milliseconds.
4. **JSON column support.** Confirm `mysqlapi` returns parsed arrays for `members`/`entityInfos` and accepts arrays on create/update. If it stringifies, do it once at the repository boundary, never in both directions.
5. **Unique index support.** Confirm the target DB user can create an index. If not, use a migration with the deployment user and still treat duplicate-key errors as the final guard.
6. **Remote socket typing.** Confirm `getIO().fetchSockets()` exposes `data.sync`; augment `SocketData` before relying on it.
7. **`emitWithAck` typing.** Confirm the Socket.IO server/client versions support `timeout().emitWithAck()` and that the event map's last parameter is the ack callback.
8. **Beta gate.** Confirm whether the beta setting is cosmetic or must be enforced server-side. The legacy gate is client-only.
9. **Member key.** The target has a per-tab `uniqueID`; the legacy feature keys membership by account UUID. Keeping UUID preserves the one-tab-per-room rule. Changing to `uniqueID` is a product change, not a port detail.
10. **Room code 0.** If the product insists on 1–10000, reject `0` at create and never generate it; otherwise list it. Do not leave the legacy hidden-room behavior.

### 13.10 Document verification notes

- Section references in the body use `§` plus the section number.
- The acceptance matrix in §10 is the source of truth for observable behavior; §12.18 adds SSR/port-specific cases.
- The target type snippets are illustrative and may need import-path adjustments (`@cinefinn/types/...`, `.js` extensions, and `verbatimModuleSyntax`).
- Code snippets are sketches, not drop-in production files. They intentionally omit telemetry, rate limiting, and project-specific logging wrappers.
- The legacy source revision and target revision at the top of the document are the baselines for every behavior described here. If either moves, re-read the relevant files before treating a quirk as current.

---

*End of document.*

