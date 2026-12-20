// Proves the claim rule: many volunteers claim ONE bundle at the same moment, exactly one wins.
//   npm run test:race                          (against the local API, http://localhost:3000)
//   node local/race-test.mjs https://abc123.execute-api.ap-south-1.amazonaws.com 10
// Against the live API this adds one clearly labelled test bundle to your table.
const API = (process.argv[2] || "http://localhost:3000").replace(/\/$/, "");
const N = Math.max(2, Number(process.argv[3]) || 10);

const post = async (path, body) => {
  const res = await fetch(`${API}${path}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  return { status: res.status, data: await res.json().catch(() => null) };
};

const made = await post("/bundles", {
  itemType: "Blankets",
  quantity: 1,
  collectionPoint: "Race test",
  destinationShelter: "Race test (sample)",
});
if (made.status !== 201) {
  console.error("Could not create the test bundle:", made.status, made.data);
  process.exit(1);
}
const id = made.data.id;
console.log(`API: ${API}\nTest bundle: ${id}\nSending ${N} claims at once...\n`);

const results = await Promise.all(
  Array.from({ length: N }, (_, i) => post(`/bundles/${id}/claim`, { name: `Volunteer ${i + 1}` }).then((r) => ({ who: `Volunteer ${i + 1}`, ...r })))
);

for (const r of results) console.log(`${r.who.padEnd(14)} -> ${r.status} ${r.data?.error ?? "claimed it"}`);
const winners = results.filter((r) => r.status === 200).length;
const refused = results.filter((r) => r.status === 409).length;
console.log(`\nWinners: ${winners}  Refused: ${refused}  Other: ${N - winners - refused}`);
console.log(winners === 1 && refused === N - 1 ? "PASS: exactly one claim won." : "FAIL: expected exactly one winner.");
process.exit(winners === 1 && refused === N - 1 ? 0 : 1);
