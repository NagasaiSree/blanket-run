# Blanket Run

A phone-friendly web app that helps volunteers get donated blankets, jackets and sweaters from collection points to shelters this winter. Built solo for Winter Hacks 2026 (WeMakeDevs x AWS).

- **Live demo:** https://blanket-run-clkvde.amplify.app
- **Demo video:** (https://youtu.be/Wo80juZWLi4?si=B1THFkigPQkdyXZ7)

## The problem
Winter donations pile up at collection points while shelters wait. When volunteers coordinate by chat, two people can turn up for the same bundle while others get missed. Blanket Run gives every bundle a single owner, and shows everyone what is still free.

## How it works
1. A collection point adds stock: item, quantity, pickup location and the shelter that needs it.
2. A volunteer enters their name and claims a bundle.
3. The claim only succeeds if the bundle is still available, so two volunteers can never take the same one. The loser sees "Someone else claimed it first."
4. The volunteer marks it delivered (only the volunteer who claimed it can), and the live counters update for everyone.

## Architecture
```mermaid
flowchart LR
  A[Volunteer phone] --> B[AWS Amplify]
  B --> C[API Gateway]
  C --> D[Lambda]
  D --> E[(DynamoDB)]
```

- **AWS Amplify** hosts the React (Vite) frontend and deploys it from this repository.
- **Amazon API Gateway** (HTTP API) exposes four routes.
- **AWS Lambda** (Node.js 22) holds the business rules.
- **Amazon DynamoDB** stores one item per bundle (partition key `id`, on-demand capacity).

### Why a conditional write
Claiming is a single DynamoDB `UpdateItem` with a condition, not a read followed by a write:

```
SET status = "Claimed", claimedBy = :name
CONDITION status = "Available"
```

DynamoDB checks the condition and applies the update as one atomic step. If ten volunteers tap Claim at the same instant, exactly one update passes and the rest are refused with HTTP 409. Delivering uses the same pattern and also requires the caller to be the volunteer who claimed it.

## API
| Method | Path | What it does |
| --- | --- | --- |
| GET | `/bundles` | List all bundles |
| POST | `/bundles` | Add stock |
| POST | `/bundles/{id}/claim` | Claim an available bundle (409 if taken) |
| POST | `/bundles/{id}/deliver` | Mark your claimed bundle delivered |

## Run locally against your AWS API
```
npm install
cp .env.example .env     # set VITE_API_URL to your API Gateway invoke URL, no trailing slash
npm run dev              # http://localhost:5173
```

## Run locally with no AWS account
Uses the same Lambda code with AWS's official DynamoDB Local (Docker image `amazon/dynamodb-local`).
```
docker compose up -d          # DynamoDB Local on port 8000
npm install
npm run local:setup           # creates the Bundles table and sample data
npm run local:api             # API on http://localhost:3000 (keep this terminal open)
cp .env.local.example .env    # in a second terminal
npm run dev
```

## Prove the claim rule
```
npm run test:race                                   # against the local API
node local/race-test.mjs <your invoke URL> 10       # against the deployed API (adds one test bundle)
```
It fires 10 claims at one bundle simultaneously and passes only if exactly one wins.

## Optional: deploy everything with AWS SAM
`template.yaml` describes the same stack as code (table, function, API, plus an S3 and CloudFront site).
```
sam build
sam deploy --guided          # region ap-south-1, stack name blanket-run
```

## Notes and limits
- Shelter names in the demo are placeholders (sample data).
- Login is a name field only, to keep the demo focused. A real version would use Amazon Cognito.
- Anyone can add stock. A real version would restrict that to verified collection points.

## What I would add next
Shelter requests so stock goes where it is needed most, smart matching of volunteers to nearby pickups, and SMS reminders for claimed bundles.

## Author
Built by Team Skystack.
