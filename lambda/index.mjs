import { randomUUID } from "node:crypto";
import { DynamoDBClient } from "@aws-sdk/client-dynamodb";
import { DynamoDBDocumentClient, ScanCommand, UpdateCommand, PutCommand } from "@aws-sdk/lib-dynamodb";

// Same code runs on AWS Lambda and against DynamoDB Local (see local/server.mjs).
const client = new DynamoDBClient(
  process.env.DYNAMODB_ENDPOINT
    ? { endpoint: process.env.DYNAMODB_ENDPOINT, region: "local", credentials: { accessKeyId: "local", secretAccessKey: "local" } }
    : {}
);
const db = DynamoDBDocumentClient.from(client);
const TABLE = process.env.TABLE_NAME || "Bundles";
const ITEM_TYPES = ["Blankets", "Jackets", "Sweaters"];

const reply = (statusCode, body) => ({
  statusCode,
  headers: { "content-type": "application/json" },
  body: JSON.stringify(body),
});

const parse = (event) => {
  try { return JSON.parse(event.body || "{}"); } catch { return null; }
};
const clean = (v, max = 80) => String(v ?? "").trim().slice(0, max);

// Item attributes on a failed condition may arrive in DynamoDB's wire format ({ S: "x" }).
const plain = (v) => (v && typeof v === "object" && "S" in v ? v.S : v);

// Scan returns at most 1 MB per call, so keep going until there is no next page.
async function listAll() {
  const items = [];
  let ExclusiveStartKey;
  do {
    const out = await db.send(new ScanCommand({ TableName: TABLE, ExclusiveStartKey }));
    items.push(...(out.Items ?? []));
    ExclusiveStartKey = out.LastEvaluatedKey;
  } while (ExclusiveStartKey);
  return items;
}

async function createBundle(event) {
  const b = parse(event);
  if (!b) return reply(400, { error: "Invalid JSON" });
  const item = {
    id: randomUUID(),
    itemType: clean(b.itemType, 30),
    quantity: Math.min(Math.max(parseInt(b.quantity, 10) || 0, 0), 1000),
    collectionPoint: clean(b.collectionPoint),
    destinationShelter: clean(b.destinationShelter),
    status: "Available",
    createdAt: new Date().toISOString(),
  };
  if (!item.itemType || !item.quantity || !item.collectionPoint || !item.destinationShelter) {
    return reply(400, { error: "All fields are required" });
  }
  if (!ITEM_TYPES.includes(item.itemType)) {
    return reply(400, { error: `Item type must be one of: ${ITEM_TYPES.join(", ")}` });
  }
  await db.send(new PutCommand({ TableName: TABLE, Item: item }));
  return reply(201, item);
}

// Claim and deliver are single conditional writes. DynamoDB checks the condition and
// applies the update as one atomic step, so two simultaneous claims cannot both win.
async function changeStatus(event, claiming) {
  const body = parse(event);
  const name = clean(body?.name, 40);
  if (!name) return reply(400, { error: "Name is required" });
  const key = name.toLowerCase();
  const id = event.pathParameters?.id;
  if (!id) return reply(400, { error: "Bundle id is required" });
  const now = new Date().toISOString();

  const params = claiming
    ? {
        UpdateExpression: "SET #s = :next, claimedBy = :name, claimedByKey = :key, claimedAt = :now",
        ConditionExpression: "attribute_exists(id) AND #s = :current",
        ExpressionAttributeValues: { ":next": "Claimed", ":current": "Available", ":name": name, ":key": key, ":now": now },
      }
    : {
        UpdateExpression: "SET #s = :next, deliveredAt = :now",
        // Names are compared ignoring case; claimedBy keeps older rows working.
        ConditionExpression: "#s = :current AND (claimedByKey = :key OR claimedBy = :name)",
        ExpressionAttributeValues: { ":next": "Delivered", ":current": "Claimed", ":name": name, ":key": key, ":now": now },
      };

  try {
    const { Attributes } = await db.send(new UpdateCommand({
      TableName: TABLE,
      Key: { id },
      ExpressionAttributeNames: { "#s": "status" },
      ReturnValues: "ALL_NEW",
      ReturnValuesOnConditionCheckFailure: "ALL_OLD", // tells us why the write was refused
      ...params,
    }));
    return reply(200, Attributes);
  } catch (err) {
    if (err.name !== "ConditionalCheckFailedException") throw err;

    const status = plain(err.Item?.status);
    const owner = String(plain(err.Item?.claimedBy) ?? "").toLowerCase();

    if (claiming) {
      if (status === "Claimed" && owner === key) return reply(200, { id, status, claimedBy: plain(err.Item.claimedBy), alreadyYours: true });
      if (status === "Delivered") return reply(409, { error: "That bundle was already delivered." });
      return reply(409, { error: "Someone else claimed it first." });
    }
    if (status === "Available") return reply(409, { error: "Claim this bundle before marking it delivered." });
    if (status === "Delivered") return reply(409, { error: "That bundle is already marked delivered." });
    return reply(409, { error: "Only the volunteer who claimed it can mark it delivered." });
  }
}

export const handler = async (event) => {
  try {
    switch (event.routeKey) {
      case "GET /bundles":
        return reply(200, await listAll());
      case "POST /bundles":
        return await createBundle(event);
      case "POST /bundles/{id}/claim":
        return await changeStatus(event, true);
      case "POST /bundles/{id}/deliver":
        return await changeStatus(event, false);
      default:
        return reply(404, { error: "Not found" });
    }
  } catch (err) {
    // Shows up in CloudWatch (Lambda > Monitor > View CloudWatch logs).
    console.error("Unhandled error", err);
    return reply(500, { error: "Server error" });
  }
};
