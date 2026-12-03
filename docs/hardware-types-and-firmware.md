# Hardware Types, DPS→DTMS Mapping, and Firmware OTA

This document describes the admin-panel behavior for the two hardware families and the backend
fields the UI expects.

## 1. Hardware types

| Type | Role | Telemetry |
| --- | --- | --- |
| **DTMS** | Distribution-transformer monitoring unit | All three phases (R/Y/B) plus neutral current |
| **DPS** | Digital phase swapper | Only the phase it is currently connected to |

The frontend resolves a device's type from the first available field:

```json
{ "deviceType": "DTMS" }
```

Aliases accepted by `app/lib/device-types.ts`: `hardwareType`, `hardware_type`, `type`, `category`.
Values are case-insensitive (`DTMS`, `dtms`, `three-phase`, `DPS`, `phase-swapper`, `single-phase`).

Until older records are migrated, devices without a type are shown as **Unspecified**. The dashboard
still reads their telemetry; the type badge simply says it is not known.

## 2. DTMS registration and discovery

DTMS units **auto-register on their first heartbeat or telemetry packet**. No manual action is
required for a normal field installation:

1. The DTMS powers up and calls the device heartbeat/telemetry endpoint.
2. The backend creates the device record.
3. The unit appears in `/admin/devices` and in the `/admin/dashboard` device picker.
4. Its three-phase readings are visible on the dashboard.

The Devices page also has an optional **Register DTMS** form. This pre-provisions a unit so it can be
selected when mapping a DPS before the DTMS has come online:

```http
POST /api/iot/devices
Authorization: Bearer <adminToken>
Content-Type: application/json

{
  "deviceId": "DTMS-0001",
  "name": "Rashmi Feeder 3",
  "location": "Chittorgarh",
  "deviceType": "DTMS"
}
```

The backend now implements this endpoint and also mirrors a DPS registration into the Device
collection, so every phase swapper is visible and editable from the Devices page.

### Editing an existing device

The Devices page has an **Edit** action on every row (and in the expanded details panel). It updates
the display name, location, hardware type, and — for a DPS — the mapped DTMS:

```http
PUT /api/iot/devices/DTMS-0001
Authorization: Bearer <adminToken>
Content-Type: application/json

{
  "name": "Rashmi Feeder 3",
  "location": "Chittorgarh",
  "deviceType": "DTMS"
}
```

For a DPS:

```http
PUT /api/iot/devices/A1B2C3D4E5
Authorization: Bearer <adminToken>
Content-Type: application/json

{
  "name": "Feeder 3 swapper",
  "location": "Chittorgarh",
  "deviceType": "DPS",
  "dtmsId": "DTMS-0001"
}
```

`deviceType` accepts `DTMS`, `DPS`, or `null` (Unspecified). A non-DPS device cannot keep a
`dtmsId`; the backend clears it. Updating a DPS mapping also updates the matching phase-swapper
record, and updating a phase-swapper mapping updates the Device record.

Changing the type here updates the Device record only. A DPS registration and its swap/fault
controls still live on the Phase Swappers page; remove that registration there if the device is not
actually a phase swapper.

On startup the backend performs a conservative migration:

- a phase-swapper registration with no matching Device row gets one (`deviceType: "DPS"`),
- a Device that has no type but is a registered phase swapper is marked `DPS`,
- legacy firmware is classified as `DTMS`/`DPS` only when the version, filename, or changelog
  contains an unambiguous marker. Anything ambiguous stays **Unspecified**.

## 3. DPS → DTMS mapping

Every DPS belongs to one DTMS (the grid monitor whose three-phase supply it references). The mapping
is collected when a DPS is registered in **Phase Swappers → Register New Phase Swapper (DPS)** and is
sent as `dtmsId`:

```http
POST /api/iot/phase-swappers
Authorization: Bearer <adminToken>
Content-Type: application/json

{
  "name": "SWA1B2C3D4E5",
  "phase": "R",
  "loadType": "Residential",
  "dtmsId": "DTMS-0001"
}
```

The phase-swapper list should return the field so it can be displayed:

```json
{
  "_id": "...",
  "name": "SWA1B2C3D4E5",
  "currentPhase": "R",
  "loadType": "Residential",
  "status": "active",
  "dtmsId": "DTMS-0001"
}
```

`dtms_id` is also accepted for compatibility. Existing swappers without a mapping show an amber
**Not mapped** badge. The Devices page cross-references the phase-swapper list so DPS rows show the
mapped DTMS even if the device record does not duplicate the field.

Every DPS card on the Phase Swappers page has an **Edit** action beside the mapping. It calls:

```http
PUT /api/iot/phase-swappers/:id
Authorization: Bearer <adminToken>
Content-Type: application/json

{ "dtmsId": "DTMS-0001" }
```

Send `{ "dtmsId": null }` to remove the mapping. The backend rejects a mapping to a device that does
not exist, to another DPS, or to the DPS itself.

The mapping dropdown is populated from `GET /api/iot/devices`, filtered to devices whose type is
`DTMS` (or, for older records, devices that are not already registered as DPS). A DPS cannot be
mapped to itself.

## 4. Dashboard telemetry shapes

The dashboard consumes a normalized shape from `app/lib/telemetry.ts`. It accepts both backend
formats:

### Nested / DPS shape

```json
{
  "timestamp": "2026-12-03T10:00:00.000Z",
  "phases": {
    "R": { "voltage": 230.1, "current": 5.2, "power": 1190, "energy": 12.5, "frequency": 50, "pf": 0.98 },
    "Y": { "voltage": 229.4, "current": 3.1, "power": 700,  "energy": 8.1,  "frequency": 50, "pf": 0.96 },
    "B": { "voltage": 231.2, "current": 4.4, "power": 1000, "energy": 10.2, "frequency": 50, "pf": 0.97 }
  },
  "neutralCurrent": 1.8
}
```

### Flat / DTMS log shape

This is the shape written by the telemetry-log pipeline. Keys may include units in parentheses.

```json
{
  "timestamp": "2026-12-03T10:00:00.000Z",
  "timestamp_display": "03/12 10:00",
  "v1(V)": 230.1, "i1(A)": 5.2, "p1(W)": 1190, "e1(kWh)": 12.5, "f1(Hz)": 50, "pf1": 0.98,
  "v2(V)": 229.4, "i2(A)": 3.1, "p2(W)": 700,  "e2(kWh)": 8.1,  "f2(Hz)": 50, "pf2": 0.96,
  "v3(V)": 231.2, "i3(A)": 4.4, "p3(W)": 1000, "e3(kWh)": 10.2, "f3(Hz)": 50, "pf3": 0.97,
  "i_n(A)": 1.8
}
```

Reading behavior:

- `GET /api/iot/latest` is tried first.
- If it does not expose a usable phases/DTMS shape, the dashboard reads the newest row from
  `GET /api/iot/logs?device_id=...&page=0&pageSize=10`.
- `GET /api/iot/history` is normalized entry-by-entry. If it returns no rows, the dashboard falls
  back to `GET /api/iot/logs` for the selected time window.
- A DPS payload that reports only one phase marks the other phases **Not reported** instead of
  presenting zero values as real measurements.
- Neutral current comes from `neutralCurrent` / `i_n` when present. If the field is absent, it is
  estimated from the three phase currents.

The backend does **not** need to change the log storage format for the dashboard fix to work.

## 5. Firmware types and auto-OTA

Firmware versions are now scoped to a hardware type. Uploads include `deviceType`:

```http
POST /api/iot/firmware/upload
Authorization: Bearer <adminToken>
Content-Type: application/json

{
  "version": "2.2.0",
  "deviceType": "DTMS",
  "channel": "stable",
  "binary_base64": "...",
  "changelog": "...",
  "minDeviceVersion": "2.0.0"
}
```

The version list should return the same field:

```json
{
  "version": "2.2.0",
  "deviceType": "DTMS",
  "channel": "stable",
  "filename": "dtms-2.2.0.bin",
  "size": 812345,
  "sha256": "...",
  "isLatest": true,
  "changelog": "...",
  "minDeviceVersion": "2.0.0",
  "createdAt": "2026-12-03T10:00:00.000Z",
  "createdBy": "admin"
}
```

The UI:

- shows a **Hardware** column and filters for All / DTMS / DPS / Unspecified,
- computes the highest version **per hardware type and channel** and labels it **Auto-OTA target**,
- displays the current `stable` / `beta` / `rc` target for DTMS and DPS at the top of the Firmware page,
- marks a row as the target using the backend's `isLatest` flag (scoped by type and channel),
- includes the type in the delete request: `DELETE /api/iot/firmware/:version?deviceType=DTMS`.

### Auto-OTA behavior

Auto-OTA is a firmware/backend responsibility. The frontend expects the backend OTA manifest to
select the highest version **for the device's own type**. A DTMS must never be offered a DPS binary,
and vice versa. Once that is true:

- publishing a higher `DTMS` version makes it the DTMS auto-OTA target for that channel,
- publishing a higher `DPS` version makes it the DPS auto-OTA target for that channel,
- devices on an older version of their own type and channel update automatically,
- the Firmware page reflects the targets and the OTA history includes the hardware type when the
  backend returns it.

Older firmware records without `deviceType` remain visible under **Unspecified**. The UI tries to
infer the type from `dtms`/`dps` markers in the version, filename, or changelog; ambiguous records are
left unspecified rather than guessed.

The backend now enforces this behavior:

- `POST /api/iot/firmware/upload` stores `deviceType` and accepts the same version once per type.
- Exactly one firmware per `(deviceType, channel)` is marked `isLatest`, chosen by highest semver.
- `POST /api/iot/firmware/check` looks up the device's `deviceType` and only offers matching firmware.
  An untyped device only sees untyped firmware.
- Manual OTA commands (`Command.command === "ota"`) are scoped the same way.
- Download tokens carry the firmware id and hardware type, so a device cannot download another
  hardware family's binary.
- OTA events record the device's hardware type when it is known.
- Firmware download URLs use `PUBLIC_BASE_URL` when it is set, otherwise they follow the incoming
  request protocol and host. This keeps OTA working against a local HTTP backend and behind a TLS
  proxy.

## 6. Backend checklist

- [x] Add `deviceType: "DTMS" | "DPS"` to device records and return it from `GET /api/iot/devices` and
      `GET /api/iot/active-devices`.
- [x] Add `POST /api/iot/devices` for optional DTMS pre-registration.
- [x] Add `PUT /api/iot/devices/:deviceId` to edit name, location, hardware type, and DPS mapping.
- [x] Add `dtmsId` to the phase-swapper model; accept it on `POST` and `PUT`, and return it in the list.
- [x] Add `deviceType` to firmware metadata; accept it on upload, return it in the list, and use it in
      the delete lookup.
- [x] Scope the OTA manifest/latest-version query by device type.
- [x] Return `deviceType` in OTA event records.
