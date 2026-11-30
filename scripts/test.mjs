import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { createHash, createHmac, randomBytes } from "node:crypto";
import worker from "../worker/index.js";

// Use real SQLite with the same migration and transaction ordering as D1.
const sqlite = new DatabaseSync(":memory:");
sqlite.exec(readFileSync(new URL("../drizzle/0000_research.sql", import.meta.url), "utf8"));
const oldProject = "test-owner/preexisting";
const firstOld = "11223344-0000-4000-8000-000000000001";
const secondOld = "11223344-0000-4000-8000-000000000002";
sqlite.prepare("INSERT INTO projects VALUES(?,?,0,?,?)").run(oldProject, "test-owner", "0".repeat(64), "0".repeat(64));
for (const id of [firstOld, secondOld]) {
  sqlite.prepare("INSERT INTO sessions(project,id,seen_at) VALUES(?,?,?)").run(oldProject, id, "2026-11-27");
  sqlite.prepare("INSERT INTO pages VALUES(?,?,'method',?,'proof','open',1,?,?,'{}')")
    .run(oldProject, id, id, "2026-11-27", "2026-11-27");
}
sqlite.exec(readFileSync(new URL("../drizzle/0001_short_ids.sql", import.meta.url), "utf8"));
sqlite.exec(readFileSync(new URL("../drizzle/0002_collaboration.sql", import.meta.url), "utf8"));
sqlite.exec(readFileSync(new URL("../drizzle/0003_oauth.sql", import.meta.url), "utf8"));
sqlite.prepare("INSERT INTO messages(project,id,revision,page,actor,target,reply_to,kind,body,created_at) VALUES(?,?,?,?,?,?,?,?,?,?)")
  .run(oldProject, "legacy-message", 1, firstOld, firstOld, null, null, "discussion", "legacy message", "2026-11-27");
sqlite.exec(readFileSync(new URL("../drizzle/0004_artifacts_provenance.sql", import.meta.url), "utf8"));
assert.equal(sqlite.prepare("SELECT origin FROM messages WHERE id=?").get("legacy-message").origin, "legacy_unknown");
let rejectNextPageAlias = false;
class Statement {
  constructor(query, args = []) { this.query = query; this.args = args; }
  bind(...args) {
    if (args.includes(undefined)) throw new Error("D1_TYPE_ERROR: Cannot bind undefined");
    return new Statement(this.query, args);
  }
  async first() {
    if (rejectNextPageAlias && this.query.startsWith("SELECT short_id FROM short_ids") && this.args[1] === "page") {
      rejectNextPageAlias = false;
      throw new TypeError("Confidential alias error marker");
    }
    return sqlite.prepare(this.query).get(...this.args) ?? null;
  }
  async all() { return { results: sqlite.prepare(this.query).all(...this.args) }; }
  execute() {
    const statement = sqlite.prepare(this.query);
    if (/\bRETURNING\b/i.test(this.query)) {
      const results = statement.all(...this.args);
      return { success:true, results, meta:{changes:results.length} };
    }
    return { success:true, results:[], meta:{changes:statement.run(...this.args).changes} };
  }
  async run() { return this.execute(); }
}
let rejectNextMessage = false;
const DB = {
  prepare: query => new Statement(query),
  async batch(statements) {
    sqlite.exec("BEGIN");
    try {
      const results = statements.map(statement => {
        const {query} = statement;
        if (rejectNextMessage && query.includes("INSERT INTO messages")) {
          rejectNextMessage = false;
          throw new Error("D1_ERROR: Confidential atomic batch error marker");
        }
        return statement.execute();
      });
      sqlite.exec("COMMIT");
      return results;
    } catch (error) {
      sqlite.exec("ROLLBACK");
      throw error;
    }
  },
};
const background = [];
const request = async (method, params, owner = "test-owner") => worker.fetch(new Request("https://test.invalid/mcp", {
  method: "POST",
  headers: owner ? { "oai-authenticated-user-id": owner } : {},
  body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
}), { DB }, { waitUntil(promise) { background.push(promise); } });
async function call(name, args, owner) {
  const response = await request("tools/call", { name, arguments: args }, owner);
  assert.equal(response.status, 200);
  const payload=JSON.parse((await response.json()).result.content[0].text);
  await Promise.all(background.splice(0));
  if (!payload.error) assert.equal(payload.context?.error, undefined, name+": missing context");
  return payload;
}
function good(output) {
  assert.equal(output.error, undefined, JSON.stringify(output.error));
  return output.result;
}
assert.equal((await (await request("server/discover")).json()).result.supportedVersions[0], "2026-07-28");
assert.equal((await (await request("tools/list")).json()).result.tools.length, 18);
assert.equal((await request("tools/call", { name: "projects" }, "")).status, 401);

const project = "abc";
const sessions = await Promise.all(Array.from({ length: 6 }, (_, i) =>
  call("join", { project, create_project: true, request_id: "join-" + i }).then(good)));
assert.equal(new Set(sessions.map(s => s.session_id)).size, 6);
const args = i => ({ project, session_id: sessions[i].session_id });
const tool = (i, name, fields = {}) => call(name, { ...args(i), ...fields });
const make = i => ({ request_id: "page-" + i, kind: i ? "lemma" : "goal", title: "研究 " + i, body: "ABC $a+b=c$" });
const created = await Promise.all(sessions.map((_, i) => tool(i, "create", make(i)).then(good)));
assert.deepEqual(created.map(x => x.revision).sort((a, b) => a - b), [1, 2, 3, 4, 5, 6]);
assert.equal(good(await tool(0, "create", make(0))).replayed, true);
assert.equal((await tool(0, "create", { ...make(0), title: "changed" })).error.code, "REQUEST_ID_REUSED");
assert.equal((await call("read", { ...args(0), page_id: created[0].page.id }, "other-owner")).error.code, "PROJECT_NOT_FOUND");
assert.equal(good(await tool(0, "search", { query: "研究" })).items.length, 6);

const lemma = created[1].page.id;
const theorem = created[2].page.id;
good(await tool(2, "relate", { request_id: "pin", source: theorem, target: lemma, relation: "depends_on", target_version: 1 }));
const edits = await Promise.all([0, 1].map(i => tool(i, "update", {
  page_id: lemma, expected_version: 1, body: "revision " + i, request_id: "edit-" + i,
})));
assert.equal(edits.filter(x => x.error?.code === "VERSION_CONFLICT").length, 1);
assert.equal(edits.filter(x => !x.error).length, 1);
const notice = good(await tool(1, "update", {
  page_id: lemma, expected_version: 2, status: "under_review", request_id: "correct", correction: { version: 1, reason: "Gap" },
}));
assert.equal(good(await tool(0, "read", { page_id: lemma, version: 1 })).page.body, "ABC $a+b=c$");
assert.equal(good(await tool(0, "read", { page_id: lemma, affected_version: 1 })).dependents.items[0].id, theorem);
assert.equal(good(await tool(0, "read", { page_id: lemma, affected_version: 2 })).dependents.items.length, 0);

const sent = good(await tool(1, "send", { request_id: "direct", to_session: sessions[0].session_id, page_id: lemma,
  kind: "request", body: "Direct proof request" }));
const reply = good(await tool(0, "send", { request_id: "reply", reply_to: sent.message.id, body: "Reply" }));
assert.equal(reply.message.target, sessions[1].session_id);
assert.equal(good(await tool(0, "history", { page_id: lemma })).items.length, 2);
assert.equal(good(await tool(2, "history", { page_id: lemma })).items.length, 0);
assert.equal(good(await tool(0, "search", { query: "proof", scope: "messages" })).items.length, 1);
assert.equal((await tool(0, "ack", { revisions: [sent.revision], view_id: "unexposed" })).error.code, "ACK_UNAVAILABLE");

const startSync = await tool(0, "sync", { after: 0, limit: 2 });
const initial = good(startSync);
const concurrentWrite = good(await tool(1, "send", { request_id: "new", body: "During sync" }));
assert(concurrentWrite.revision > initial.through);
const revisionIds = initial.items.map(x => x.revision);
let step = initial;
while (step.has_more) {
  step = good(await tool(0, "sync", { limit: 2, after: step.next_after, through: step.through }));
  revisionIds.push(...step.items.map(x => x.revision));
}
assert.deepEqual(revisionIds, Array.from({ length: initial.through }, (_, i) => i + 1));
assert.deepEqual(good(await tool(0, "sync")).items.map(x => x.revision), [concurrentWrite.revision]);
assert.equal(good(await tool(0, "sync")).pending_notices.length, 2);
const beforeAck = (await tool(0, "overview")).state;
const ack = await tool(0, "ack", { revisions: [notice.revision, sent.revision] });
assert.equal(ack.state.state_hash, beforeAck.state_hash);
assert.equal(ack.state.message_hash, beforeAck.message_hash);
assert.equal(ack.state.unacknowledged_important, 0);
assert.equal(good(await call("join", args(0))).fetched_revision, concurrentWrite.revision);

const skipped = good(await tool(2, "sync", { after: initial.through }));
assert.equal(skipped.items.length, 1);
assert.equal((await tool(2, "overview")).state.fetched_revision, 0);
const scoped = good(await tool(2, "sync", { after: 0, limit: 25 }));
assert(!scoped.items.some(e => e.revision === sent.revision || e.revision === reply.revision));
const exported = good(await tool(2, "sync", { export_all: true, limit: 25 }));
assert.equal(exported.items.find(e => e.revision === sent.revision).payload.message.body, sent.message.body);

const assignment = { page_id: lemma, action: "claim" };
await Promise.all([0, 1].map(i => tool(i, "assign", { ...assignment, request_id: "claim" }).then(good)));
assert.equal(good(await tool(2, "read", { page_id: lemma })).current_claims.length, 2);
good(await tool(0, "assign", { ...assignment, action: "release", request_id: "release" }));
const file = { provider: "chatgpt_library", filename: "proof.lean", file_id: "test-reference", sha256: "a".repeat(64) };
const material = good(await tool(0, "create", { kind: "material", request_id: "file", title: "material", body: "", details: { files: [file] } }));
assert.deepEqual(good(await tool(5, "read", { page_id: material.page.id })).page.details.files, [file]);
assert.equal(good(await tool(5, "search", { query: "proof.lean", kind: "material" })).items[0].id, material.page.id);
assert.equal((await tool(5, "overview")).state.revision, sqlite.prepare("SELECT count(*) AS total FROM events").get().total);

// ART registration, bundled Library/Space references, and formal-proof evidence.
const libraryFiles = [
  { type:"library_file", provider:"chatgpt_library", library_file_id:"lib-main", file_id:"file-main", version_id:"ver-main",
    filename:"Main.lean", location:"Library/ABC/Main.lean", description:"Formal proof source" },
  { type:"library_file", provider:"chatgpt_library", library_file_id:"lib-support", file_id:"file-support", version_id:"ver-support",
    filename:"Support.lean", location:"Library/ABC/Support.lean", description:"Supporting declarations" },
  { type:"space_page", space_id:"space-research", page_id:"space-page-1",
    url:"https://chatgpt.com/g/g-p-example/space/space-page-1", description:"Research notes and discussion" },
];
const proofDetails = {
  statement:"For every n in the stated domain, P(n).",
  conditions:"n is a positive natural number; all definitions are in the declared Lean namespace.",
  proof:"The proof term is stored in the referenced Lean source.",
  assumptions:["Classical.choice"],
  verification:"kernel_checked",
  formal_proof:{
    formal_system:"Lean 4", verifier:"Lean kernel", verifier_version:"4.15.0",
    command:"lake env lean Main.lean", axioms:["Classical.choice"],
    verification_result:"accepted", verification_exit_code:0,
    proof_file:{library_file_id:"lib-main",file_id:"file-main",version_id:"ver-main",filename:"Main.lean"},
    verification_log:{library_file_id:"lib-log",file_id:"file-log",version_id:"ver-log",filename:"lean.log"},
    related_rn:["RN-1"], related_artifacts:["ART-000002"],
  },
  files:libraryFiles,
};
const artifactOne = good(await tool(0,"create",{
  request_id:"artifact-auto-1",kind:"proof",title:"Kernel checked package",body:"Reusable formal proof package.",
  artifact_type:"formal_proof",details:proofDetails,
}));
assert.equal(artifactOne.page.artifact_number,"ART-000001");
assert.equal(artifactOne.page.artifact_type,"formal_proof");
assert.equal(artifactOne.page.details.files.length,3);
assert.deepEqual(artifactOne.page.details.files,libraryFiles);
const artifactTwo = good(await tool(1,"publish",{
  request_id:"artifact-auto-2",title:"Dataset package",body:"Reusable dataset package.",kind:"material",artifact_type:"dataset",
}));
assert.equal(artifactTwo.artifact_number,"ART-000002");
const concurrentArtifacts = await Promise.all([0,1,2,3].map(i=>tool(i,"register_artifact",{
  request_id:"artifact-concurrent-"+i,page_id:created[i].page.id,artifact_type:"research_material",
})));
concurrentArtifacts.forEach(good);
const allArtifactNumbers = [artifactOne.page.artifact_number,artifactTwo.artifact_number,
  ...concurrentArtifacts.map(x=>x.result.artifact_number)];
assert.equal(new Set(allArtifactNumbers).size,6);
assert.deepEqual(allArtifactNumbers.map(x=>Number(x.slice(4))).sort((a,b)=>a-b),[1,2,3,4,5,6]);
const registerArgs={request_id:"artifact-replay",page_id:created[4].page.id,artifact_type:"program"};
const registered=good(await tool(4,"register_artifact",registerArgs));
const registeredReplay=good(await tool(4,"register_artifact",registerArgs));
assert.equal(registeredReplay.replayed,true);
assert.equal(registeredReplay.artifact_number,registered.artifact_number);
assert.equal((await tool(4,"register_artifact",{...registerArgs,artifact_type:"dataset"})).error.code,"REQUEST_ID_REUSED");
assert.equal((await tool(5,"register_artifact",{page_id:created[4].page.id,artifact_type:"program",request_id:"artifact-duplicate"})).error.code,"ARTIFACT_EXISTS");
assert.equal(sqlite.prepare("SELECT count(*) AS n FROM artifacts WHERE project=?").get("test-owner/abc").n,7);
const artifactMapping=sqlite.prepare("SELECT a.number,a.page,r.number AS rn FROM artifacts a JOIN research_numbers r ON r.project=a.project AND r.page=a.page WHERE a.project=? AND a.number=1").get("test-owner/abc");
assert.equal(artifactMapping.page,artifactOne.page.id);
const artifactRead=good(await tool(0,"read",{page_id:artifactOne.page.id}));
const artifactReadByNumber=good(await tool(0,"read",{page_id:"ART-000001"}));
assert.equal(artifactReadByNumber.page.id,artifactOne.page.id);
assert.equal(artifactRead.page.artifact_number,"ART-000001");
assert.equal(artifactRead.page.research_number,"RN-"+artifactMapping.rn);
assert.equal(artifactRead.page.id,artifactMapping.page);
assert.equal(good(await tool(0,"search",{artifact_number:"ART-000001"})).items[0].id,artifactOne.page.id);
assert.equal(good(await tool(0,"search",{query:"Lean kernel"})).items.some(x=>x.id===artifactOne.page.id),true);
const invalidKernel=await tool(0,"create",{
  request_id:"invalid-kernel-checked",kind:"proof",title:"Rejected verifier run",body:"Must not be marked kernel checked.",
  details:{verification:"kernel_checked",formal_proof:{formal_system:"Lean 4",verifier:"Lean kernel",verifier_version:"4.15.0",
    command:"lake env lean Main.lean",verification_result:"rejected",verification_exit_code:1,
    proof_file:{library_file_id:"lib-bad-proof"},verification_log:{library_file_id:"lib-bad-log"}}},
});
assert.equal(invalidKernel.error.code,"VERIFICATION_EVIDENCE_REQUIRED");
const invalidReproduction=await tool(0,"update",{
  request_id:"invalid-reproduction",page_id:artifactOne.page.id,expected_version:1,
  details:{...proofDetails,verification:"reproduced"},
});
assert.equal(invalidReproduction.error.code,"REPRODUCTION_EVIDENCE_REQUIRED");
const reproducedDetails={...proofDetails,verification:"reproduced",formal_proof:{...proofDetails.formal_proof,
  reproduction:{environment:"Independent Linux runner",verifier:"Lean kernel",verifier_version:"4.15.0",
    command:"lake env lean Main.lean",result:"accepted",exit_code:0,log_file:{library_file_id:"lib-reproduction-log"}}}};
const reproduced=good(await tool(0,"update",{request_id:"reproduced-proof",page_id:artifactOne.page.id,
  expected_version:1,details:reproducedDetails}));
assert.equal(reproduced.page.details.verification,"reproduced");
assert.equal(good(await tool(0,"search",{query:"Independent Linux runner"})).items[0].id,artifactOne.page.id);
const proofStates=good(await tool(0,"create",{request_id:"proof-states",kind:"proof",title:"Verification states",body:"State coverage.",details:{verification:"draft"}}));
assert.equal(proofStates.page.details.verification,"draft");
const formalizedState=good(await tool(0,"update",{request_id:"proof-formalized",page_id:proofStates.page.id,expected_version:1,
  details:{verification:"formalized",formal_proof:{formal_system:"Lean 4",proof_file:{library_file_id:"formalized-proof"}}}}));
assert.equal(formalizedState.page.details.verification,"formalized");
const failedState=good(await tool(0,"update",{request_id:"proof-failed",page_id:proofStates.page.id,expected_version:2,
  details:{verification:"failed",formal_proof:{formal_system:"Lean 4",verification_result:"rejected",verification_exit_code:1}}}));
assert.equal(failedState.page.details.verification,"failed");
const otherArtifactSession=good(await call("join",{project:"other",create_project:true,request_id:"other-artifact-session"}));
const otherProjectArtifact=good(await call("create",{project:"other",session_id:otherArtifactSession.session_id,
  request_id:"other-project-artifact",kind:"material",title:"Cross-project artifact",body:"Global ART sequence.",artifact_type:"other"}));
assert.equal(otherProjectArtifact.page.artifact_number,"ART-000008");

// Sending, retrieval by sync, and explicit ack are three separate states.
const receiptSession=good(await call("join",{project,request_id:"receipt-session"}));
const provenanceMessage=good(await tool(0,"send",{
  request_id:"provenance-send",to_session:receiptSession.session_id,kind:"discussion",important:true,
  body:"AI-readable summary",origin:"user_directive",original_text:"Please preserve this exact user wording.",
  summary:"User requests preservation of the exact wording.",
}));
assert.equal(provenanceMessage.message.origin,"user_directive");
assert.equal(provenanceMessage.message.delivery.status,"sent");
assert.equal(sqlite.prepare("SELECT count(*) AS n FROM message_receipts WHERE message_id=?").get(provenanceMessage.message.id).n,0);
const receivedResponse=await call("sync",{project,session_id:receiptSession.session_id,limit:100});
const received=good(receivedResponse);
const receivedEvent=received.items.find(x=>(x.payload?.message?.id??x.payload?.id)===provenanceMessage.message.id);
assert(receivedEvent);
assert.equal(receivedEvent.payload.origin,"user_directive");
assert.equal(receivedEvent.message_receipt.state,"retrieved");
assert.equal(receivedResponse.context.inbox.important.find(x=>x.message_id===provenanceMessage.message.id).message_state,"retrieved");
const recipientHistory=good(await call("history",{project,session_id:receiptSession.session_id,limit:100}));
const recipientMessage=recipientHistory.items.find(x=>x.id===provenanceMessage.message.id);
assert.equal(recipientMessage.original_text,"Please preserve this exact user wording.");
assert.equal(recipientMessage.summary,"User requests preservation of the exact wording.");
const senderHistory=good(await tool(0,"history",{limit:100}));
const senderMessage=senderHistory.items.find(x=>x.id===provenanceMessage.message.id);
assert(senderMessage.target_retrieved_at);
assert.equal(senderMessage.target_acknowledged_at,null);
good(await call("ack",{project,session_id:receiptSession.session_id,revisions:[provenanceMessage.revision]}));
const acknowledgedHistory=good(await tool(0,"history",{limit:100}));
assert(acknowledgedHistory.items.find(x=>x.id===provenanceMessage.message.id).target_acknowledged_at);
assert.equal(sqlite.prepare("SELECT origin FROM messages WHERE id=?").get("legacy-message").origin,"legacy_unknown");

const migrated = await Promise.all([firstOld, secondOld].map(session_id =>
  call("resume", { project: "preexisting", session_id }).then(good)));
assert.equal(migrated[0].session_id, "11223344");
assert.notEqual(migrated[0].session_id, migrated[1].session_id);
assert.match(migrated[1].session_id, /^[0-9a-f]{8}$/);
const oldRead = async page_id => good(await call("read", {
  project: "preexisting", session_id: migrated[1].session_id, page_id,
})).page;
assert.equal((await oldRead("11223344")).id, firstOld);
const oldCollision = await oldRead(secondOld);
assert.notEqual(oldCollision.short_id, "11223344");
assert.equal((await oldRead(oldCollision.short_id)).id, secondOld);

const actor = sessions[0].short_id;
const recipient = sessions[5].short_id;
const lemmaShort = created[1].page.short_id;
const researchPage = created[2].page.short_id;
assert.equal(good(await call("read", { project, session_id: actor, page_id: lemmaShort + "@1" })).page.version, 1);
assert.equal((await call("read", { project, session_id: actor, page_id: lemmaShort + "@1", version: 2 })).error.code, "INVALID_INPUT");
assert.equal((await call("read", { project, session_id: actor, page_id: "ffffffff" })).error.code, "PAGE_NOT_FOUND");
assert.equal(good(await call("create", { ...make(0), project, session_id: actor })).replayed, true);

const minimal = { project, session_id: actor, title: "Abc minimal publish", body: "Published text" };
const [one, two] = await Promise.all([call("publish", minimal).then(good), call("publish", { ...minimal, session_id: sessions[0].session_id }).then(good)]);
assert.match(one.page_id, /^[0-9a-f]{8}$/);
assert.equal(one.page_id, two.page_id);
assert.equal(Number(one.replayed) + Number(two.replayed), 1);
assert.equal(one.body, undefined);

const requestText = "Confidential test request body";
const publish = {
  project, session_id: actor, request_id: "bundle-test", title: "Test bundle", body: "Full proof",
  dependencies: [lemmaShort, lemmaShort], references: [researchPage + "@1"],
  next_step: "Check the exact sign",
  request: { body: requestText, to_session: recipient },
};
const revisionBefore = (await tool(0, "overview")).state.revision;
const errors = [];
const previousError = console.error;
console.error = line => errors.push(JSON.parse(line));
try {
  rejectNextMessage = true;
  const failed = await call("publish", publish);
  assert.equal(failed.error.code, "INTERNAL");
  assert.match(failed.error.trace_id, /^[0-9a-f-]{36}$/);
  assert.equal(errors[0].trace_id, failed.error.trace_id);
  assert.equal(errors[0].failure_phase, "write.commit");
  assert.equal(errors[0].exception_type, "Error");
  assert.equal(errors[0].failure_category, "d1_error");
  assert.equal(errors[0].write_revision, undefined);
} finally {
  console.error = previousError;
}
assert.equal((await tool(0, "overview")).state.revision, revisionBefore);
assert.equal(good(await tool(0, "search", { query: "Test bundle" })).items.length, 0);
assert.equal(sqlite.prepare("SELECT count(*) AS count FROM messages WHERE body=?").get(requestText).count, 0);
const saved = good(await call("publish", publish));
assert.equal(saved.linked, 2);
assert.equal(saved.request_saved, true);
assert.equal(saved.revision, revisionBefore + 1);
assert.equal((await tool(0, "overview")).state.revision, revisionBefore + 2);
assert.equal(good(await call("publish", publish)).replayed, true);
const bundle = good(await tool(0, "read", { page_id: saved.page_id }));
assert.equal(bundle.current_links.items.find(x => x.relation === "depends_on").target_version, 3);
const hidden = good(await tool(4, "sync", { after: revisionBefore, include_payload: true }));
assert.equal(hidden.items.length, 1);
assert.equal(JSON.stringify(hidden).includes(requestText), false);
assert.equal(hidden.items[0].payload.links.length, 2);

const receipt = good(await call("resume", { project, session_id: recipient }));
assert.equal(receipt.requests.find(x => x.short_id === saved.page_id).excerpt, requestText);
assert.equal(good(await call("ack", { project, session_id: recipient, revisions: [saved.revision + 1] })).acknowledged[0], saved.revision + 1);
assert(!good(await call("resume", { project, session_id: recipient })).requests.some(x => x.short_id === saved.page_id));
const resumed = good(await call("resume", { project, session_id: actor }));
assert.equal(resumed.checkpoint.short_id, saved.page_id);
assert.equal(resumed.checkpoint.next_step, "Check the exact sign");

const revised = good(await call("revise", { project, session_id: sessions[1].short_id,
  page_id: lemmaShort, expected_version: 3,
  correction: { version: 3, reason: "Test correction to pinned premise" } }));
assert.equal(revised.page_id, lemmaShort);
assert.equal(revised.version, 4);
const afterCorrection = good(await call("resume", { project, session_id: actor, after: resumed.through }));
assert.equal(afterCorrection.dependency_corrections[0].corrected_version, 3);
assert.equal(afterCorrection.dependency_corrections[0].replacement_version, 4);
assert(afterCorrection.related_updates.some(x => x.short_id === lemmaShort));
assert.equal(good(await tool(0, "read", { page_id: saved.page_id })).dependency_corrections[0].short_id, lemmaShort);

const aliasFailure = { ...minimal, request_id: "alias-failure", title: "Confidential alias test page" };
console.error = line => errors.push(JSON.parse(line));
try {
  rejectNextPageAlias = true;
  const failed = await call("publish", aliasFailure);
  assert.equal(failed.error.code, "INTERNAL");
  assert.equal(errors[1].trace_id, failed.error.trace_id);
  assert.equal(errors[1].failure_phase, "format.short_id");
  assert.equal(errors[1].exception_type, "TypeError");
  assert.equal(errors[1].write_revision, failed.state.revision);
  const replay = good(await call("publish", aliasFailure));
  assert.equal(replay.revision, errors[1].write_revision);
  assert.equal(replay.replayed, true);
} finally {
  console.error = previousError;
}
assert.equal(JSON.stringify(errors).includes("Confidential"), false);
assert.equal(JSON.stringify(errors).includes("bundle-test"), false);

const recorded = [];
const previousInfo = console.info;
console.info = line => recorded.push(JSON.parse(line));
try {
  good(await tool(0, "search", { query: "Confidential search marker" }));
  await tool(0, "read", { page_id: "ffffffff" });
} finally {
  console.info = previousInfo;
}
assert.equal(recorded.length, 2);
assert.equal(recorded[0].tool, "search");
assert.equal(recorded[1].code, "PAGE_NOT_FOUND");
assert(recorded.every(entry => entry.release === "1.3.0" && Number.isInteger(entry.duration_ms)));
assert.equal(JSON.stringify(recorded).includes("Confidential"), false);

// Notification delivery, historical pages, broad search, declaration and telemetry.
const branch = "independent-check";
const broadcast = { ...minimal,title:"RN broadcast for ABC",body:"局所補題 \\alpha beta exact phrase",request:{body:"team request text"} };
const announcement = good(await call("publish", broadcast));
assert.equal(announcement.research_number, "RN-"+announcement.revision);
assert.equal(good(await call("publish", {...broadcast,view_id:branch})).replayed, true);
assert.equal(sqlite.prepare("SELECT target FROM messages WHERE revision=? AND project=?").get(announcement.revision+1,"test-owner/abc").target,null);
const partner = args(3);
let operation=await call("search",{...partner,query:"missing",view_id:branch});
assert(operation.context.inbox.important.some(item=>item.revision===announcement.revision+1 && item.body==="team request text"));
assert.equal((await call("ack",{...partner,revisions:[announcement.revision+1],view_id:"new-fork"})).error.code,"ACK_UNAVAILABLE");
operation=await call("read",{...partner,page_id:announcement.page_id,view_id:branch,ack_revisions:[announcement.revision+1]});
assert.equal(operation.context.acknowledgement.acknowledged[0],announcement.revision+1);
assert(!operation.context.inbox.important.some(item=>item.revision===announcement.revision+1));
assert((await call("search",{...partner,query:"missing",view_id:"new-fork"})).context.inbox.important.some(item=>item.revision===announcement.revision+1));
const publicComment=good(await tool(3,"send",{page_id:announcement.page_id,request_id:"public-comment",body:"Public beta comment"}));
const actualReply=good(await call("send",{...minimal, title:undefined,body:"An answer for beta",request_id:"comment-reply",reply_to:publicComment.message.id}));
operation=await call("search",{...partner,query:"notfound",view_id:"replies"});
assert(operation.context.inbox.regular.some(item=>item.revision===actualReply.revision&&item.reason==="message_reply"));
assert.equal(good(await tool(3,"history",{thread_id:actualReply.message.id})).items.length,2);
assert.equal(good(await tool(2,"history",{thread_id:reply.message.id})).items.length,0);
assert(good(await tool(3,"read",{page_id:announcement.page_id})).related.pages[publicComment.message.page].discussion.some(x=>x.id===actualReply.message.id));
const fullSearch=good(await tool(3,"search",{query:'("exact phrase" OR "beta comment") AND NOT excluded',scope:"all"}));
assert(fullSearch.items.some(x=>x.type==="page"&&x.body===broadcast.body));
assert(fullSearch.items.some(x=>x.type==="message"&&x.body==="Public beta comment"));
assert.equal(good(await tool(3,"search",{research_number:announcement.research_number})).items[0].short_id,announcement.page_id);
good(await tool(1,"publish",{title:"R999: older label A",body:"legacy"}));
good(await tool(2,"publish",{title:"R999: older label B",body:"legacy"}));
const ambiguous=good(await tool(3,"search",{research_number:"R999",detail:"brief"}));
assert.equal(ambiguous.items.length,2);
assert.equal(ambiguous.legacy_number.ambiguous,true);
assert.equal(good(await tool(3,"search",{number_prefix:"R",number_from:998,number_to:1000})).items.length,2);
const batch=good(await tool(3,"read",{page_ids:[lemmaShort,lemmaShort+"@4",lemmaShort+"@1",announcement.page_id]}));
assert.equal(batch.items.length,3);
assert.equal(batch.items[1].version,1);
const correctionInbox=(await call("read",{...args(2),page_id:researchPage,view_id:"verify-correction"})).context.inbox;
assert(correctionInbox.important.some(x=>x.reason==="dependency_correction"));
const note=good(await tool(0,"assign",{action:"focus",page_id:announcement.page_id,request_id:"focus-test",target:"Check valuation",method:"Use a local determinant"}));
assert.equal(note.focus.method,"Use a local determinant");
assert(good(await tool(3,"overview")).team.items.some(x=>x.focus?.method===note.focus.method));
assert(good(await tool(3,"read",{page_id:announcement.page_id})).related.pages[publicComment.message.page].declarations.some(x=>x.method===note.focus.method));
const narrowView="budget-test";
const latest=good(await tool(1,"send",{kind:"request",body:"team retry",request_id:"team-retry"}));
const narrow=(await call("search",{...partner,query:"missing",view_id:narrowView,notice_limit:1,budget_bytes:2300})).context.inbox;
assert.equal(narrow.important[0].revision,latest.revision);
assert.equal(narrow.next_before.important,latest.revision);
assert.equal((await call("ack",{...partner,revisions:[announcement.revision+1],view_id:narrowView})).error.code,"ACK_UNAVAILABLE");
const nextInbox=(await call("search",{...partner,query:"missing",view_id:narrowView,notice_before:narrow.next_before.important})).context.inbox;
assert(nextInbox.important.some(item=>item.revision===announcement.revision+1));
const response = good(await tool(3,"send",{request_id:"accept-team",reply_to:nextInbox.important.find(item=>item.revision===announcement.revision+1).message_id,
  body:"Starting the check",request_status:"in_progress"}));
assert.equal(good(await tool(3,"history",{thread_id:response.message.id})).items[0].request_status,"in_progress");
const syncStart=(await tool(3,"overview")).state.revision;
const newer=good(await tool(0,"revise",{page_id:announcement.page_id,expected_version:1,body:"First rewrite"}));
const newest=good(await tool(0,"revise",{page_id:announcement.page_id,expected_version:2,body:"Second rewrite"}));
const revisionSlice={after:syncStart,through:newest.revision,limit:100};
assert.deepEqual(good(await tool(3,"sync",{...revisionSlice,mode:"exact"})).items.map(x=>x.revision),[newer.revision,newest.revision]);
const compressed=good(await tool(3,"sync",{...revisionSlice,mode:"research"}));
assert.deepEqual(compressed.items.map(x=>x.revision),[newest.revision]);
assert.deepEqual(compressed.collapsed_revisions,[newer.revision]);
const hiddenCommon=await tool(2,"read",{page_id:lemmaShort});
assert(!JSON.stringify(hiddenCommon).includes("Direct proof request"));
const stats=good(await tool(3,"stats",{api:"read",for_session:sessions[3].short_id,limit:10}));
assert(stats.items.some(x=>x.page_refs.length>1 && Object.hasOwn(x.stages,"read.body") && Object.hasOwn(x.stages,"state") && x.response_bytes>x.request_bytes));
assert(good(await tool(3,"stats",{aggregate:true})).items.some(x=>x.api==="publish"&&x.errors>0&&x.p95>=0));
assert(!JSON.stringify(good(await tool(3,"stats",{api:"search"}))).includes("exact phrase"));
assert.equal(sqlite.prepare("SELECT count(*) AS n FROM research_numbers WHERE project=?").get("test-owner/abc").n,
  sqlite.prepare("SELECT count(*) AS n FROM pages WHERE project=?").get("test-owner/abc").n);
console.log("PASS: legacy compatibility, ART sequencing/idempotency/concurrency, Library and Space references, formal proof evidence gates, message provenance and delivery receipts, atomic publication, direct/team requests, notification paging, search, read, sync, and telemetry.");

const issuer = "https://test.invalid";
const resource = issuer+"/external/mcp";
const callback = "https://chatgpt.com/connector_platform_oauth_redirect";
const mac = randomBytes(32);
const memberEmails = ["first@example.invalid","second@example.invalid"];
const memberDigest = email=>createHmac("sha256",mac)
  .update("member."+Buffer.from(email).toString("base64url")).digest("base64url");
const env = {
  DB,RESEARCH_OAUTH_ISSUER:issuer,RESEARCH_OWNER_ID:"test-owner",
  RESEARCH_OAUTH_MAC_KEY:mac.toString("base64url"),
  RESEARCH_OAUTH_MEMBERS:JSON.stringify(memberEmails.map(memberDigest)),
};
const siteFetch = (path,options) => worker.fetch(new Request(issuer+path,options),env);
const rpc = (method,params,token,path="/external/mcp",extra={}) => siteFetch(path,{
  method:"POST",headers:{"Content-Type":"application/json","Mcp-Protocol-Version":"2026-07-28",
    ...(token&&{Authorization:"Bearer "+token}),...extra},
  body:JSON.stringify({jsonrpc:"2.0",id:1,method,params}),
});
const oauthCall = async (name,arguments_,token) => {
  const response=await rpc("tools/call",{name,arguments:arguments_},token);
  assert.equal(response.status,200);
  const reply=(await response.json()).result;
  assert.equal(reply.resultType,"complete");
  return JSON.parse(reply.content[0].text);
};
assert.equal((await rpc("tools/list",{},null)).status,401);
assert.equal((await rpc("tools/list",{},randomBytes(32).toString("base64url"))).status,401);
assert.equal((await rpc("tools/call",{name:"projects"},null,"/mcp",{"oai-authenticated-user-id":"another"})).status,401);
assert.equal((await siteFetch("/.well-known/oauth-authorization-server")).status,200);
const reg=await siteFetch("/oauth/register",{method:"POST",body:JSON.stringify({redirect_uris:[callback]})});
assert.equal(reg.status,201);
const {client_id} = await reg.json();
const formPost=(path,input,headers={})=>siteFetch(path,{
  method:"POST",headers,body:new URLSearchParams(input),
});
async function grantCode(email, scope, siteId = email) {
  const verifier = randomBytes(32).toString("base64url");
  const state = randomBytes(32).toString("base64url");
  const params = new URLSearchParams({client_id,redirect_uri:callback,response_type:"code",state,scope,resource,
    code_challenge:createHash("sha256").update(verifier).digest("base64url"),code_challenge_method:"S256"});
  const start=await siteFetch("/oauth/authorize?"+params);
  assert.equal(start.status,303);
  const location=start.headers.get("location");
  if (location.startsWith(callback+"?")) {
    const returned = new URL(location).searchParams;
    assert.equal(returned.get("state"),state);
    return {error:returned.get("error")};
  }
  const session=start.headers.get("set-cookie").split(";")[0];
  const end=await formPost(location,{decision:"accept"},{origin:issuer,cookie:session,
    "oai-authenticated-user-id":siteId,"oai-authenticated-user-email":email});
  assert.equal(end.status,303);
  const returned = new URL(end.headers.get("location")).searchParams;
  assert.equal(returned.get("iss"),issuer);
  assert.equal(returned.get("state"),state);
  return {code:returned.get("code"),error:returned.get("error"),verifier};
}
assert.equal((await grantCode("unlisted@example.invalid","research.access")).error,"access_denied");
assert.equal((await grantCode("","research.access","synthetic-site-id")).error,"access_denied");
assert.equal((await grantCode(memberEmails[0],"research.access unknown")).error,"invalid_scope");
async function exchangeCode(email, scope) {
  const {code,verifier}=await grantCode(email,scope);
  assert(code);
  const input={grant_type:"authorization_code",client_id,redirect_uri:callback,resource,code,code_verifier:verifier};
  const bad=await formPost("/oauth/token",{...input,code_verifier:randomBytes(32).toString("base64url")});
  assert.equal((await bad.json()).error,"invalid_grant");
  const valid=await formPost("/oauth/token",input);
  assert.equal(valid.status,200);
  const replayed=await formPost("/oauth/token",input);
  assert.equal((await replayed.json()).error,"invalid_grant");
  return valid.json();
}
const first=await exchangeCode(memberEmails[0],"research.access offline_access");
const second=await exchangeCode(memberEmails[1],"research.access");
for (const token of [first.access_token,second.access_token]) {
  const listed=(await (await rpc("tools/list",{},token)).json()).result;
  assert.equal(listed.resultType,"complete");
  assert.equal(listed.tools.length,18);
  assert(listed.tools.some(tool=>tool.name==="stats"));
  assert(listed.tools.some(tool=>tool.name==="projects"));
  const resumed=good(await oauthCall("resume",args(0),token));
  assert.equal(resumed.session_id,sessions[0].short_id);
  assert(good(await oauthCall("projects",{},token)).items.some(item=>item.project==="preexisting"));
  assert.equal(good(await oauthCall("resume",{project:"preexisting",session_id:firstOld},token)).session_id,firstOld.slice(0,8));
  assert(Array.isArray(good(await oauthCall("stats",args(0),token)).items));
  assert(Array.isArray(good(await oauthCall("sync",{...args(0),export_all:true},token)).items));
}
const shared=good(await oauthCall("join",{project:"other",request_id:"other-project",create_project:true},first.access_token));
assert.equal(good(await oauthCall("resume",{project:"other",session_id:shared.short_id},second.access_token)).session_id,shared.short_id);
const written=good(await oauthCall("publish",{...args(0),title:"OAuth shared test",body:"Synthetic page",request_id:"oauth-shared"},first.access_token));
const found=good(await tool(0,"search",{query:"OAuth shared test",scope:"pages"}));
assert(found.items.some(item=>item.short_id===written.page_id));
assert(good(await oauthCall("revise",{...args(0),page_id:written.page_id,expected_version:1,body:"Second member edited it",request_id:"oauth-edit"},second.access_token)).version===2);
const native = await rpc("tools/call",{name:"projects"},null,"/mcp",{
  "oai-authenticated-user-id":"synthetic-native-user","oai-authenticated-user-email":memberEmails[1],
});
assert.equal(native.status,200);
assert(good(JSON.parse((await native.json()).result.content[0].text)).items.some(item=>item.project==="other"));
const refreshInput={grant_type:"refresh_token",client_id,resource,refresh_token:first.refresh_token};
const fresh=await formPost("/oauth/token",refreshInput);
assert.equal(fresh.status,200);
const rotated=await fresh.json();
assert.equal((await rpc("tools/list",{},rotated.access_token)).status,200);
const reused=await formPost("/oauth/token",refreshInput);
assert.equal((await reused.json()).error,"invalid_grant");
assert.equal((await rpc("tools/list",{},rotated.access_token)).status,401);
assert.equal((await rpc("tools/list",{},first.access_token)).status,401);
assert.equal((await rpc("tools/list",{},second.access_token)).status,200);
env.RESEARCH_OAUTH_MEMBERS=JSON.stringify([memberDigest(memberEmails[0])]);
assert.equal((await rpc("tools/list",{},second.access_token)).status,401);
console.log("PASS: equal OAuth access across projects, shared legacy sessions and tools, native compatibility, allowlist removal, and refresh replay revocation.");
