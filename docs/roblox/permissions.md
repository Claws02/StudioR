<!-- Written by tests/compatibility/permissions.test.ts. Refresh with: npx vitest run tests/compatibility -u -->
# Every Roblox request and permission

The server refuses anything that is not in this table. Paths, permissions and stability are checked against Roblox's own OpenAPI file by `tests/unit/operations.test.ts`. Addresses are on `apis.roblox.com` unless another host is shown.

- **read** only looks, **write** changes something, **publish** is something players see. StudioR asks before every publish, whoever or whatever started it.
- Roblox marks some calls beta or experimental, and may change them. StudioR shows Roblox's own error when that happens.

| What it does | Request | Key permission | Effect | Roblox calls it |
|---|---|---|---|---|
| Lists the public experiences of the connected account | `GET games.roblox.com/v2/users/{user}/games` | none | read | experimental |
| Lists a group's experiences | `GET games.roblox.com/v2/groups/{group}/games` | none | read | experimental |
| Lists the places in an experience | `GET develop.roblox.com/v1/universes/{universe}/places` | none | read | experimental |
| Reads an experience's name and settings | `GET /cloud/v2/universes/{universe}` | none | read | stable |
| Changes experience settings | `PATCH /cloud/v2/universes/{universe}` | `universe:write` | write | stable |
| Reads a place's name and description | `GET /cloud/v2/universes/{universe}/places/{place}` | none | read | stable |
| Changes a place's name or description | `PATCH /cloud/v2/universes/{universe}/places/{place}` | `universe.place:write` | write | stable |
| Makes a new experience | `POST /universes/v1/universes/create` | `universe:write` | write | experimental |
| Uploads the place file, and publishes it when asked | `PATCH /assets/v1/assets/{place}` | `universe-places:write`, `universe:publish` | publish | beta |
| Uploads a picture, model or sound | `POST /assets/v1/assets` | `asset:write` | write | beta |
| Asks whether an upload has finished (any one of these permissions is enough) | `GET /assets/v1/operations/{operation}` | `asset:write`, `universe-places:write`, `universe:publish` | read | beta |
| Lists saved and published versions | `GET /place-version-history-api/v1/{place}/history` | `universe.place:read` | read | experimental |
| Puts an earlier version back | `POST /assets/v1/assets/{place}/versions:rollback` | `asset:write`, `universe-places:write` | publish | beta |
| Restarts servers so players get the new version | `POST /cloud/v2/universes/{universe}:restartServers` | `universe:write` | publish | stable |
| Runs a check inside the real Roblox engine | `POST /cloud/v2/universes/{universe}/places/{place}/versions/{version}/luau-execution-session-tasks` | `universe.place.luau-execution-session:write` | write | stable |
| Reads the result of that check | `GET /cloud/v2/universes/{universe}/places/{place}/versions/{version}/luau-execution-sessions/{session}/tasks/{task}` | `universe.place.luau-execution-session:read`, `universe.place.luau-execution-session:write` | read | stable |
| Reads what the check printed | `GET /cloud/v2/universes/{universe}/places/{place}/versions/{version}/luau-execution-sessions/{session}/tasks/{task}/logs` | `universe.place.luau-execution-session:read`, `universe.place.luau-execution-session:write` | read | stable |
| Lists data stores | `GET /cloud/v2/universes/{universe}/data-stores` | `universe-datastores.control:list` | read | stable |
| Lists the keys in a data store | `GET /cloud/v2/universes/{universe}/data-stores/{store}/entries` | `universe-datastores.objects:list` | read | stable |
| Reads one saved value | `GET /cloud/v2/universes/{universe}/data-stores/{store}/entries/{entry}` | `universe-datastores.objects:read` | read | stable |
| Changes one saved value | `PATCH /cloud/v2/universes/{universe}/data-stores/{store}/entries/{entry}` | `universe-datastores.objects:update` | write | stable |
| Sends a message to running servers | `POST /cloud/v2/universes/{universe}:publishMessage` | `universe-messaging-service:publish` | publish | stable |
