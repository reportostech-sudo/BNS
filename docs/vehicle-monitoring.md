# Vehicle monitoring

Select **Fleet map** to watch the GPS positions of vehicles that match the fleet filters. Hover, focus, or tap a marker to see the vehicle registration and status. A numbered marker groups vehicles whose positions overlap at the current zoom. Use **Fit vehicles** to bring all matching vehicles back into view.

Select **View details → Live GPS** to watch a single vehicle. **Follow vehicle** keeps it in view as it moves. Turn off following to inspect another area, or select **Center vehicle** to return to its latest position. Both maps check for new fixes every five seconds while the page is visible. The movement you see depends on how often the tracker sends GPS fixes.

### Google Maps

Set `GOOGLE_MAPS_BROWSER_KEY` in the test host’s `.env` and restart Nirman to use Google Maps in Fleet map and GPS history. A [Google Maps Demo Key](https://developers.google.com/maps/documentation/javascript/demo-key) works for testing. For a standard key, enable the Maps JavaScript API and restrict the key to your Nirman website, such as `https://bns.ostech.com.np/*`. Add the local website origin separately if testing there. Nirman uses OpenStreetMap when the key is blank or Google Maps fails to load. Individual **Open map** links open Google Maps directly.

Choose a vehicle in **Fleet status** and open **GPS history**. **Full day map** opens on today in Nepal time. Pick another date and select **Show day** to see all recorded positions for that day on one map.

Select **Play** to replay the day from its first GPS fix through its last. Use **Pause**, **Restart**, the timeline, or **Playback speed** to review a section. The clock shows Nepal time, and the speed display shows the latest reading at the playback position. Gaps longer than 15 minutes appear as breaks in the route and are skipped during playback.

Choose **Journeys** to review start and end times, estimated distances, and individual routes. Select **Show route** to expand and replay a journey. Choose **GPS points** to review or replay individual fixes, 25 per page.

The full-day map keeps the complete route in the player. Its GPS fix table shows 25 readings per page. Select a row to jump to that reading in the player.

### GPS alerts

Select **Manage device → GPS alert settings** to set a per-vehicle speed limit and offline timeout. A new GPS fix that crosses above the speed limit creates an alert in **Vehicle details → GPS alerts**. The timeout controls when the vehicle’s status changes to offline or stale.

For a confirmed compatible direct tracker, select **Receive alarms from a WanWay S20-compatible tracker** and choose the device alarms to record. Supported reports include possible collisions, sharp turns, rollover, hard braking, rapid acceleration, SOS, and power alarms. Nirman records these events when the tracker sends them, even if the event has no valid map position. Verify the tracker model and enable its onboard alarms with the vendor’s configuration tools. [WanWay S20 alarm packet specification](https://www.traccar.org/protocol/5023-gt06/S20WanWayProtocol2021.03.22V21.pdf#page=16)

### Hourly equipment billing

Open **Equipment → vehicle → Work billing**, or use **Work billing** in Live GPS. For cranes, JCBs, and excavators billed by the hour, set the equipment meter unit to **Hours**. In a daily log, choose **Travel** for mobilization or demobilization, **Company work** for internal work, **Client work** for work you invoice, or **Supplier work** for work a supplier charges you. For client or supplier work, enter only the on-site work hours within that log’s meter usage.

After a supervisor approves the logs, select the approved work for one vehicle, project, and billing direction. **Prepare client invoice** opens a Sales draft. **Prepare supplier bill** opens a Purchase draft. Enter the agreed hourly rate and review the draft in Accounts. Nirman calculates the quantity from the approved on-site work logs and prevents the same logs from appearing on multiple active bills. Travel and GPS journey distance stay outside that bill calculation.

### Work suggestions from GPS

Open **Vehicle monitoring → vehicle → Work suggestions** for an hour-meter machine. A user with equipment-log approval or tracker management access can set a circular work zone for the machine’s project using a centre point, radius, and effective date. A later effective date replaces the earlier boundary for subsequent days. An inactive work zone stops suggestions from its effective date.

Suggested work sums intervals with estimated engine-running readings at both ends, inside the same active work zone. The fixes must be up to two minutes apart, show at least 10 m of displacement, and both report speeds from 0.5 to below 5 km/h. The speed inferred from distance and elapsed time must also stay below 5 km/h. These thresholds are evidence rules for the estimate.

The report lists travel, on-site time to review, and key-on time without engine evidence separately. Gaps over five minutes are left out. Stationary work, such as crane lifts, needs evidence from the operator log or hour meter because GPS measures position. Review and approve the work hours in Equipment before using them in a client invoice or supplier bill.

### Key-on time, engine runtime, and fuel

Open **Manage device → Engine detection** to configure a vehicle. Use the external supply reading in **Vehicle details → Live GPS** while the key is on with the engine stopped, and again while the engine is running. Enter the maximum key-only voltage and minimum running voltage for that vehicle. Alternator behaviour varies, so calibrate each vehicle separately. For a vehicle whose voltage ranges overlap, use a dedicated engine signal or meter for dependable runtime.

**Activity** reports key-on time from ACC and estimated engine runtime from ACC paired with external supply voltage. Two consecutive engine readings must agree and be no more than five minutes apart. Missing voltage and readings between the thresholds remain unclassified. The report shows the time covered by the estimate. Compatible WanWay GT06 heartbeats supply external voltage directly. Traccar forwarding uses the device's `power` attribute in volts. Nirman HTTP senders can include `external_voltage` with `ignition_on` in position reports. The tracker's own battery reading is separate.

The comparison chart can show confirmed refills, fuel from approved daily logs, or measured fuel use. Measured fuel requires a compatible device or integrator to send a cumulative litres-used counter as `fuel_used_litres_total` with its position. Litres per running hour uses intervals with both measurements. Use refill records and fuel logs when the tracker has no consumption reading.

**Fuel** shows existing equipment requests, confirmed refills, and fuel entered in daily logs. A daily log can refer to a confirmed refill, so the two totals are shown separately. Choose **Open Equipment fuel** to request, approve, or record a refill according to your permissions. Tank level is an optional sensor reading. A compatible HTTP device can send it as `fuel_level_percent` from 0 to 100. Standard GT06 location packets supply GPS data and do not provide a tank reading.

## Direct GT06 connection

1. On the Nirman host, set `GPS_GT06_PORT=5023` and restart the app. The receiver binds to `127.0.0.1` by default. Set `GPS_GT06_HOST` to the server's network address or to `0.0.0.0` to accept packets on all IPv4 interfaces.
2. Allow TCP 5023 to reach that host. If the host sits behind a router, forward the public TCP port to the Nirman host's TCP port. Verify the connection from outside the local network. The GPS device connects to the TCP receiver independently of the website's HTTPS address and proxy.
3. In Nirman, open **Vehicle monitoring**, add or select the vehicle's tracker, and choose **Manage device → Set up direct GT06**. Save the 15-digit IMEI from the tracker label and make sure the device is enabled.
4. Set the compatible tracker to the public endpoint. On the BNS test domain, the SMS supplied for this device is `SERVER,1,bns.ostech.com.np,5023,0#`. Keep a record of the vendor's original settings for rollback. The tracker needs an active cellular data plan and the correct APN.
5. Check **Last TCP contact** in Vehicle monitoring. A recent contact with **Waiting for GPS fix** means the tracker has checked in and can report a position once it acquires a GPS fix. The dashboard displays new status on its next refresh.

The tracker health panel displays the last SIM signal grade and, when supplied by the tracker, the internal battery grade. The WanWay heartbeat variant sends external supply voltage instead of an internal battery grade while externally powered. The panel shows external supply voltage in a separate field. The reported timestamp helps distinguish fresh readings from older ones.

The native receiver supports standard GT06 login, heartbeat, and GPS location packets, with device timestamps in UTC. It matches an explicitly linked IMEI and accepts the GT06 binary protocol over plain TCP. Reported fields include location, speed, heading, and ignition when the tracker provides it in a supported heartbeat. Exact packet support depends on the hardware model and firmware. See the [GT06 protocol specification](https://www.traccar.org/protocol/5023-gt06/GT06_GPS_Tracker_Communication_Protocol_v1.8.1.pdf).

## HTTP device setup

1. Add the vehicle to **Equipment** if it is not already registered.
2. In **Vehicle monitoring**, select **Add GPS device**, choose the vehicle, and enter the tracker serial number or device reference.
3. Copy the one-time bearer token and telemetry URL. Configure the device, GPS tracking platform, or an adapter to send HTTP JSON to a reachable Nirman address. Use HTTPS for devices connecting over the internet. Replace a displayed localhost address with the address reachable by the device.

## Telemetry format

Send `POST /api/vehicle-monitoring/telemetry/<tracker-id>` with `Authorization: Bearer <device-token>` and `Content-Type: application/json`.

```json
{
  "recorded_at": "2026-12-15T15:30:00+05:45",
  "latitude": 27.7172,
  "longitude": 85.324,
  "speed_kph": 32.5,
  "ignition_on": true,
  "heading_deg": 90,
  "odometer_km": 12045.7,
  "battery_voltage": 12.6,
  "fuel_level_percent": 63,
  "fuel_used_litres_total": 1252.8
}
```

Use the actual GPS fix timestamp with its time zone. Latitude, longitude, and the timestamp are required. The remaining fields are optional. A successful newer report returns `{"accepted":true}`. A report with the same timestamp or an older timestamp returns `{"accepted":false}` and leaves the latest position in place.

The dashboard and calculated totals such as today's distance refresh every 30 seconds. The offline timeout starts from the latest GPS fix and defaults to 10 minutes. Set the tracker to send more frequently than its offline timeout. If the tracker uses a proprietary protocol, configure its platform or gateway to translate its messages into this HTTP format.

Use **Manage device** to disable a tracker or replace a lost token. Users with tracker management access can manage devices for their permitted vehicles. View-only users see GPS data for vehicles in their permitted projects.

## Optional Traccar forwarding

For a deployment that uses Traccar, the gateway can receive the device's TCP messages and forward decoded positions to Nirman. Use a separate listening port or host if the native receiver is also running. Check the exact model against the [Traccar supported device list](https://www.traccar.org/devices/).

1. Register the test vehicle in Nirman. Enter the hardware identifier that Traccar will use, usually the tracker IMEI, as the **Tracker serial number or device reference**.
2. On the test host, configure `NIRMAN_TRACCAR_FORWARD_URL` with the tracker endpoint and append `?format=traccar`. For Docker on the same host as Nirman, an example URL is `http://host.docker.internal:3000/api/vehicle-monitoring/telemetry/<tracker-id>?format=traccar`. Set `NIRMAN_TRACCAR_TOKEN` to the device token in a private environment file.
3. Start the one-vehicle gateway with `docker compose --env-file /path/to/private-gps-test.env -f deploy/traccar-test.compose.yaml up -d`. Open the Traccar admin interface on the host at `http://127.0.0.1:8082`, create the admin account, and register only the test tracker using the same hardware identifier.
4. Have the network administrator route public TCP 5023 on the test domain to the gateway host. Verify the connection from outside that network. Save the device's original server and port for rollback.
5. Once the gateway is reachable and the installer confirms that the device accepts the command, send the server-change SMS from the authorized phone. For a compatible device on the BNS test domain, the command is `SERVER,1,bns.ostech.com.np,5023,0#`. Check that both Traccar and Nirman show a fresh position.

See [Traccar position forwarding](https://www.traccar.org/forward/) for the forwarding settings. This example uses one Nirman device token and one registered tracker.
