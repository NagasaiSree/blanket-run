// Creates the Bundles table in DynamoDB Local and adds sample data.
import { DynamoDBClient, CreateTableCommand } from "@aws-sdk/client-dynamodb";
import { DynamoDBDocumentClient, PutCommand } from "@aws-sdk/lib-dynamodb";

const client = new DynamoDBClient({
  endpoint: process.env.DYNAMODB_ENDPOINT || "http://localhost:8000",
  region: "local",
  credentials: { accessKeyId: "local", secretAccessKey: "local" },
});
const db = DynamoDBDocumentClient.from(client);

try {
  await client.send(new CreateTableCommand({
    TableName: "Bundles",
    BillingMode: "PAY_PER_REQUEST",
    AttributeDefinitions: [{ AttributeName: "id", AttributeType: "S" }],
    KeySchema: [{ AttributeName: "id", KeyType: "HASH" }],
  }));
  console.log("Table created");
} catch (e) {
  if (e.name !== "ResourceInUseException") throw e;
  console.log("Table already exists");
}

const items = [
  ["b1", "Blankets", 25, "Anna Nagar Community Hall", "Sample Shelter A"],
  ["b2", "Jackets", 12, "College NSS Office", "Sample Shelter B"],
  ["b3", "Blankets", 40, "Temple Street Drop Point", "Sample Shelter A"],
  ["b4", "Sweaters", 18, "Library Front Desk", "Sample Shelter C"],
];
for (const [id, itemType, quantity, collectionPoint, destinationShelter] of items) {
  await db.send(new PutCommand({
    TableName: "Bundles",
    Item: { id, itemType, quantity, collectionPoint, destinationShelter, status: "Available" },
  }));
}
console.log("Sample data added");
