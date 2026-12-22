# FrostGuard

**A winter driving co-pilot for North Indian highways: which 2 km stretches will be foggy at the moment you reach them, when to leave instead, and a voice warning before you drive into one.**

FrostGuard is a full-screen dark map with a risk overlay. It has two modes:

1. **Plan.** Enter a trip, for example Jaipur → Delhi at 05:30. FrostGuard splits the route into 2 km stretches. It scores each stretch from 0 to 100 using the hourly forecast for the time you will reach it, accident hotspots and recent driver reports, and explains every score. It also compares 10 departure times ("leave at 10:00: high-risk road drops from 92 km to 0 km").
2. **Drive.** A simulated drive with a tilted, heading-up camera that follows the car. A heads-up display shows the risk where you are, the visibility and the next hazard. A voice alert in English or Hindi (Amazon Polly) plays a few km before each high-risk zone. You can report fog with one tap or by voice, and the road re-scores within seconds.

Built for [WeMakeDevs Winter Hacks](https://www.wemakedevs.org/aws/winter) on AWS.

## Architecture

```mermaid
flowchart LR
    driver(["👤 Driver<br/>browser / phone"])
    subscriber(["📧 Email subscriber"])

    subgraph client["Frontend · React + Vite + MapLibre GL"]
        ui["Plan & Drive UI<br/>risk map · HUD · reports"]
        sim["Drive simulation<br/>along-route alert lookahead"]
    end

    subgraph aws["AWS Cloud · ap-south-1 (Mumbai)"]
        amplify["AWS Amplify Hosting<br/>CI/CD · static hosting"]
        apigw["Amazon API Gateway<br/>HTTP API · CORS · throttling"]
        sched["Amazon EventBridge Scheduler<br/>every 30 min"]

        subgraph compute["AWS Lambda · Python 3.12 · arm64"]
            api["ApiFunction<br/>route risk · reports · voice · subscribe"]
            refresh["RefreshFunction<br/>corridor re-score · briefing"]
        end

        subgraph location["Amazon Location Service"]
            maps["Maps<br/>dark style + tiles"]
            routes["Routes<br/>CalculateRoutes"]
            places["Places<br/>Geocode"]
        end

        subgraph data["Data, AI & messaging"]
            ddb[("Amazon DynamoDB<br/>reports with TTL · corridor cache")]
            bedrock["Amazon Bedrock<br/>report classification · warnings"]
            polly["Amazon Polly<br/>Kajal · en-IN / hi-IN"]
            sns["Amazon SNS<br/>email briefings"]
        end
    end

    subgraph external["External"]
        meteo["Open-Meteo<br/>hourly forecast"]
    end
    sam["AWS SAM<br/>infrastructure as code"]

    driver --> ui
    ui <--> sim
    amplify -. "hosts" .-> client
    ui -->|"map style + tiles (API key)"| maps
    ui -->|"HTTPS /api/*"| apigw
    apigw --> api

    api --> routes
    api --> places
    api -->|"~19 points per route"| meteo
    api <--> ddb
    api --> bedrock
    api --> polly
    api -->|"subscribe"| sns

    sched -->|"invoke"| refresh
    refresh --> routes
    refresh --> meteo
    refresh <--> ddb
    refresh -->|"publish"| sns
    sns --> subscriber

    sam -. "sam deploy" .-> aws

    classDef actor fill:#232F3E,stroke:#232F3E,color:#fff
    classDef frontend fill:#DD344C,stroke:#A3253A,color:#fff
    classDef network fill:#8C4FFF,stroke:#6A35D6,color:#fff
    classDef compute fill:#ED7100,stroke:#B85700,color:#fff
    classDef database fill:#C925D1,stroke:#9A1CA0,color:#fff
    classDef ai fill:#01A88D,stroke:#017A66,color:#fff
    classDef integration fill:#E7157B,stroke:#B0105E,color:#fff
    classDef external fill:#5A6B86,stroke:#3E4A5E,color:#fff

    class driver,subscriber actor
    class ui,sim,amplify frontend
    class apigw,maps,routes,places network
    class api,refresh compute
    class ddb database
    class bedrock,polly ai
    class sched,sns integration
    class meteo,sam external

    style aws fill:#FFF8EE,stroke:#FF9900,stroke-width:2px,color:#232F3E
    style client fill:#F4F6F9,stroke:#5A6B86,stroke-dasharray:4 3,color:#232F3E
    style compute fill:#FFF1E0,stroke:#ED7100,color:#232F3E
    style location fill:#F3EDFF,stroke:#8C4FFF,color:#232F3E
    style data fill:#F2FBF9,stroke:#01A88D,color:#232F3E
    style external fill:#F4F6F9,stroke:#5A6B86,stroke-dasharray:4 3,color:#232F3E
```

| Layer | AWS service | Role |
|---|---|---|
| Hosting | AWS Amplify Hosting | Builds and serves the React app from Git (`amplify.yml`) |
| Maps | Amazon Location Service (Maps) | Dark map style and tiles through a referer-restricted API key |
| API | Amazon API Gateway (HTTP API) | `/api/*` routes, CORS, throttling (20 req/s, burst 50) |
| Compute | AWS Lambda (Python 3.12, arm64) | `ApiFunction` for requests, `RefreshFunction` for scheduled re-scoring |
| Routing | Amazon Location Service (Routes, Places) | Driving geometry and place search |
| Storage | Amazon DynamoDB | Single table: reports expired by TTL, compressed corridor cache |
| AI | Amazon Bedrock | Classifies free-text reports and writes trip warnings, with keyword and template fallbacks |
| Voice | Amazon Polly | Neural voice Kajal for English and Hindi alerts |
| Notifications | Amazon SNS | Email subscriptions and corridor briefings |
| Scheduling | Amazon EventBridge Scheduler | Runs `RefreshFunction` every 30 minutes |
| Deployment | AWS SAM | Every resource and IAM policy in `backend/template.yaml` |

The design keeps two things off the live alert path:

- **No LLM call.** Bedrock runs when a report is submitted and once per route analysis. Alerts during the drive are built from engine output with fixed English and Hindi templates (`frontend/src/lib/alerts.ts`).
- **No server round trip for alert timing.** The car's position and the alert lookahead run in the browser. The lookahead is measured along the route, so hazards behind the car or on other roads never trigger an alert.

| Path | What it is |
|---|---|
| `backend/template.yaml` | AWS SAM template defining every AWS resource, including the Location Maps API key |
| `backend/src/app.py` | API Lambda handler and router |
| `backend/src/refresh.py` | Scheduled corridor refresh and SNS briefing |
| `backend/src/frostguard/scoring.py` | Rules-based risk engine (weights, fog index, safety floors) |
| `backend/src/frostguard/analysis.py` | 2 km segments, interpolated weather, hazard zones, departure options |
| `backend/src/frostguard/reports.py` | Community reports: validation, confidence, TTL |
| `backend/src/frostguard/ai.py` | Bedrock calls with keyword fallbacks (English, Hinglish, Devanagari) |
| `backend/local_server.py` | Runs the same handler locally without AWS |
| `frontend/src/components/MapView.tsx` | MapLibre map: risk lines, fog heatmap, hotspots, report pins, follow camera |
| `frontend/src/hooks/useDriveSimulation.ts` | Simulated drive and lookahead alerts |

## Risk model

```
R = 0.45·Fog&Visibility + 0.20·AccidentHistory + 0.20·RoadReports&Rain + 0.15·TimeOfDay
```

- **Granularity:** the route is scored in 2 km stretches. Weather is sampled about every 15 km and interpolated along the route, because Open-Meteo's model grid is a few km, so sampling more densely adds no information. Hotspots and reports are matched per 2 km stretch, so a local pocket is not averaged away.
- **Fog & visibility** is the higher of two values: a risk derived from forecast visibility, and a radiation-fog score built from the temperature–dew point gap, humidity, wind, low cloud and WMO fog codes.
- **Safety floors:** forecast visibility of 200 m or less is always Critical (score ≥ 76). Visibility of 500 m or less, or a validated high-severity report of fog, an accident or an obstruction, is always at least High (score ≥ 51).
- **Hazard zones:** consecutive High or Critical stretches are merged into one zone, with at most one short gap. You get one alert per zone, not one per stretch.
- **Temperature alone is never used to infer frost, ice or a slippery road.** Slippery-road warnings come only from driver reports.
- **Report confidence:** 0.4 base, plus 0.2 per independent nearby report (up to +0.4), plus 0.2 if the forecast agrees. A report is validated at 0.6 or above. Reports expire through DynamoDB TTL after 2 to 4 hours (poor-lighting reports last 7 days).
- The weights are starting values for calibration. They are not a validated accident-prediction model.

## Data honesty

| Data | Status |
|---|---|
| Weather | Open-Meteo **model forecasts**, not road-side observations |
| Accident hotspots | **Illustrative placeholders** in `hotspots.py`, to be replaced with MoRTH black-spot data |
| Driver reports | User-submitted; validated only when corroborated |
| "Demo scenario" toggle and "Simulate fog ahead" button | Add **simulated** fog for recording the video. Everything they affect is labelled SIMULATED in the map HUD, the alert, the stretch details and the API response |
| The drive | A **simulated** vehicle moving along the route; no real GPS tracking |

## Run locally (no AWS account needed)

```bash
# terminal 1 - API on http://127.0.0.1:8000 (Python 3.11+, standard library only)
cd backend
python local_server.py

# terminal 2 - web app on http://localhost:5173
cd frontend
npm install
npm run dev
```

Locally, the app uses:
- OSRM for routing
- a free CARTO dark map style
- a JSON file in place of DynamoDB
- a keyword classifier in place of Bedrock
- the browser's speech API in place of Polly

Checks:

```bash
cd backend
python scripts/smoke_test.py                       # handler end to end
python scripts/morning_check.py                    # next 05:30 departure, real forecast
python scripts/morning_check.py dense-fog-demo     # same, with simulated fog
python scripts/morning_check.py --inject 150 160   # simulated fog pocket at km 150-160
python scripts/run_refresh.py                      # scheduled refresh handler
python scripts/http_check.py                       # all endpoints through the Vite proxy

# browser check with the installed Microsoft Edge (pip install playwright)
python ../frontend/scripts/ui_check.py screenshots
```

## Deploy to AWS (ap-south-1)

Prerequisites: AWS CLI v2, AWS SAM CLI and Python 3.13, with credentials configured via `aws configure`.

```bash
cd backend
sam build
sam deploy --guided          # stack name frostguard, region ap-south-1
aws location describe-key --key-name frostguard-maps --query Key --output text   # map key for the frontend
```

Parameters:

- `BedrockModelId`: a Bedrock model or inference profile enabled in your account. If empty, the keyword classifier and template warnings are used.
- `AllowedOrigin`: your Amplify URL.
- `MapKeyReferer`: your Amplify URL followed by `/*`.
- `RoutingProvider`: `amazon-location` (default) or `osrm`.
- `PollyEnabled`

Frontend, using Amplify Hosting:

1. Create a new app from your Git repository. Turn on the monorepo setting with app root `frontend`. The build uses `amplify.yml`.
2. Set these environment variables:
   - `VITE_API_URL`: the `ApiUrl` stack output.
   - `VITE_AMAZON_LOCATION_API_KEY`: the key from the command above.
   - `VITE_AWS_REGION`: `ap-south-1`.
3. Deploy. Then run `sam deploy` again with `AllowedOrigin` and `MapKeyReferer` set to the Amplify URL.

## API

| Method | Path | Body / query |
|---|---|---|
| GET | `/api/health` | |
| GET | `/api/places?q=` | |
| GET | `/api/hotspots` | |
| GET | `/api/corridor?id=nh48-jaipur-delhi` | |
| POST | `/api/route-risk` | `{origin, destination, waypoints?, departure?, scenario?, inject_fog?: {from_km, to_km}}` |
| GET / POST | `/api/reports` | `{location, category?, severity?, description?}` |
| POST | `/api/speak` | `{text, language: "en-IN" \| "hi-IN"}` |
| POST | `/api/subscribe` | `{email}` |
# aws-hack
