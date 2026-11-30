import { researchOAuth, nativeResearchOwner } from "./oauth.js";

const VERSION = "2026-07-28";
const RELEASE = "1.3.0";
const EMPTY_HASH = "0".repeat(64);
const kinds = [
  "goal", "question", "task", "definition", "proposition", "lemma", "theorem",
  "proof", "hypothesis", "counterexample", "conditional", "reduction", "experiment",
  "failed_method", "obstacle", "literature", "method", "material", "decision",
];
const statuses = ["open", "in_progress", "proposed", "unchecked", "under_review",
  "checked", "formalized", "conditional", "refuted", "superseded", "resolved"];
const relations = ["related", "depends_on", "proves", "refutes", "reduces_to",
  "generalizes", "corrects", "replaces", "equivalent", "stronger_than", "weaker_than", "special_case_of", "resolved_by", "verifies"];
const messageKinds = ["discussion", "question", "proposal", "objection", "request",
  "reply", "correction", "announcement"];
const messageOrigins = ["user_directive", "agent_proposal", "agent_report", "system_notice"];
const artifactTypes = ["formal_proof", "program", "dataset", "research_material", "other"];
const str = (maxLength, minLength = 1) => ({ type: "string", minLength, maxLength });
const int = (minimum, maximum = Number.MAX_SAFE_INTEGER) => ({ type: "integer", minimum, maximum });
const en = (...values) => ({ type: "string", enum: values });
const bool = { type: "boolean" };
const id = { ...str(36, 36), pattern: "^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$" };
const obj = (properties, required = []) => ({ type: "object", properties, required, additionalProperties: false });
const arr = (items, maxItems) => ({ type: "array", items, maxItems });
const slug = { ...str(64), pattern: "^[a-z0-9]+(?:-[a-z0-9]+)*$" };
const refPattern = id.pattern.slice(1, -1) + "|[0-9a-f]{8}|ART-[0-9]{6,}";
const ref = { ...str(36, 8), pattern: "^(?:" + refPattern + ")$" };
const pageRef = { ...str(53, 8), pattern: "^(?:" + refPattern + ")(?:@[1-9][0-9]{0,15})?$" };
const base = { project: slug, session_id: ref };
const key = { request_id: str(128) };
const revisions = { ...arr(int(1), 50), minItems: 1 };
const common = {
  ack_revisions: revisions, view_id: str(64), notice_before: int(1),
  notice_limit: int(1, 20), include_acknowledged: bool,
};
const retrieve = {
  detail: en("brief", "full"), budget_bytes: int(2000, 180000), related_limit: int(0, 20),
  depth: int(0, 3), related_full: bool, sort: en("recent", "oldest", "revision_desc", "revision_asc"),
};
const filters = { author: ref, since: str(35), until: str(35), from_revision: int(1), to_revision: int(1) };
const libraryRef = obj({
  library_file_id: str(512), file_id: str(512), version_id: str(512),
  filename: str(256), location: str(1024), description: str(1000),
}, []);
const file = obj({
  type: en("library_file", "space_page", "r2_file", "external_file"),
  filename: str(256), provider: en("chatgpt_library", "r2", "external"),
  library_file_id: str(512), file_id: str(512), version_id: str(512),
  location: str(1024), version: str(128), sha256: { ...str(64, 64), pattern: "^[0-9a-fA-F]{64}$" },
  space_id: str(512), page_id: str(512), url: str(2048), description: str(1000),
}, []);
const formalProof = obj({
  formal_system: str(128), verifier: str(256), verifier_version: str(128), command: str(2000),
  axioms: arr(str(1000), 64), verification_result: en("not_run", "accepted", "rejected", "error"),
  verification_exit_code: int(0, 255), proof_file: libraryRef, verification_log: libraryRef,
  related_rn: arr(str(32), 64), related_artifacts: arr(str(32), 64),
  reproduction: obj({ environment: str(512), verifier: str(256), verifier_version: str(128),
    command: str(2000), result: en("accepted", "rejected", "error"), exit_code: int(0, 255), log_file: libraryRef }, []),
}, []);
const details = obj({
  statement: str(8000), conditions: str(6000), proof: str(32000),
  assumptions: arr(str(1500), 16), verification: en("unchecked", "reviewed", "draft", "formalized", "kernel_checked", "reproduced", "failed"),
  formal_proof: formalProof, verification_notes: str(6000), verifies_version: int(1), files: arr(file, 40),
  literature: obj({ doi: str(512), arxiv_id: str(100), source: str(2000), theorem_number: str(200),
    claim: str(8000), conditions: str(6000) }),
  novelty: obj({ status: en("unchecked", "known", "partly_known", "candidate_novel", "inconclusive"), evidence: str(6000) }),
});
const pageFields = { title: str(240), body: str(32000, 0), status: en(...statuses), details };
const toolSpecs = [];
function tool(name, description, properties, required) {
  toolSpecs.push({ name, description, inputSchema: obj(properties, required) });
}
function scoped(name, description, properties = {}, required = []) {
  tool(name, description, { ...base, ...common, ...properties }, ["project", "session_id", ...required]);
}
function write(name, description, properties, required) {
  scoped(name, description, { ...key, ...properties }, ["request_id", ...required]);
}
tool("join", "Create or resume a project session. Keep session_id. Reuse request_id when retrying a new join. Set create_project to create a missing project.", {
  project: slug, session_id: ref, ...key, ...common, create_project: bool,
}, ["project"]);
scoped("overview", "Get goals and the research team's focus, results, and checkpoints. Last activity is recorded activity.", {
  ...retrieve, per_session: int(1, 8), limit: int(1, 50), offset: int(0),
});
write("create", "Create a research page. Use Markdown and LaTeX. Mark hypotheses and unproven assumptions explicitly. Set artifact_type to register a file package and receive an ART number in the same atomic write. details.statement and conditions hold the proposition and hypotheses; details.formal_proof records the formal system, proof file, verifier evidence, axioms, logs, and related RN/ART.", {
  kind: en(...kinds), ...pageFields, artifact_type: en(...artifactTypes),
}, ["kind", "title", "body"]);
scoped("read", "Read page_id or a batch of page_ids (short ID, UUID, or ART number; @version supported). Includes discussion, dependencies, and corrections.", {
  ...retrieve, page_id: pageRef, page_ids: { ...arr(pageRef, 30), minItems: 1 }, version: int(1),
  affected_version: int(1), offset: int(0), limit: int(1, 50),
});
write("update", "Edit a page with expected_version. details replaces the entire details object. Use details.statement/conditions for the proposition and hypotheses, and details.formal_proof for formal system, proof file, verifier, command, axioms, result, log, related RN/ART, and reproduction evidence. kernel_checked requires accepted with exit code 0 and Library proof/log references.", {
  page_id: ref, expected_version: int(1), ...pageFields,
  correction: obj({ version: int(1), reason: str(2000) }, ["version", "reason"]),
}, ["page_id", "expected_version"]);
scoped("search", "Search pages and visible messages. Filter by artifact_number such as ART-000001 or use ART numbers in page_id for read/update. AND, OR, NOT, phrases in double quotes. Returns text and related context by default. Omit query to browse.", {
  ...retrieve, ...filters, query: str(512, 0), scope: en("pages", "messages", "all"), kind: en(...kinds),
  status: en(...statuses), research_number: str(32), artifact_number: str(32), number_from: int(1), number_to: int(1),
  number_prefix: en("RN", "R", "G", "L"), offset: int(0), limit: int(1, 50),
});
write("relate", "Add or remove a typed relationship. depends_on points from a result to its premise. target_version pins an immutable version; omit for a floating link.", {
  source: ref, target: pageRef, relation: en(...relations), target_version: int(1), remove: bool,
}, ["source", "target", "relation"]);
write("send", "Post a message to a page, the project, or one session. Replies inherit page and direct scope. Set origin and, when available, keep the user original_text separate from the AI summary. A successful send means stored, not read; retrieval and explicit acknowledgement are tracked separately.", {
  page_id: ref, to_session: ref, reply_to: id, kind: en(...messageKinds), body: str(12000), important: bool,
  origin: en(...messageOrigins), original_text: str(12000, 0), summary: str(4000, 0),
  request_status: en("accepted", "in_progress", "resolved", "declined"),
}, ["body"]);
scoped("history", "Read visible discussion newest first, optionally limited to a page. Includes provenance, original user text, AI summary, and retrieval/ack receipt fields. Reuse next_before as before for older messages.", {
  ...retrieve, ...filters, page_id: ref, kind: en(...messageKinds), thread_id: id,
  before: int(1), after: int(0), limit: int(1, 100),
});
write("assign", "Claim/release a page or declare current focus with action=focus and target/method. Parallel work is allowed.", {
  page_id: ref, action: en("claim", "release", "focus", "clear_focus"), target: str(500),
  method: str(800), obstacle: str(800), related_pages: arr(ref, 12),
}, ["action"]);
scoped("sync", "Fetch revision-ordered changes. Retrieved messages receive a per-recipient receipt; only ack records explicit confirmation of important notices. Start with fetched_revision or an explicit after. For the next page, pass next_after and through together. Set include_payload for full records. Request export_all to replay the owner's full archive (including direct messages) without moving the fetched cursor.", {
  ...retrieve, after: int(0), through: int(0), limit: int(1, 100), mode: en("exact", "research"),
  export_all: bool, include_payload: bool, notices_after: int(0),
});
scoped("ack", "Acknowledge explicitly read important changes by revision. A revision must have been fetched by sync or shown by resume first.", {
  revisions,
}, ["revisions"]);
tool("projects", "List your projects. Omit project and session_id for an account-level project list.", {
  ...base, after: slug, limit: int(1, 50),
}, []);

scoped("publish", "Publish with title and body. Optional dependencies pin the version read; use id@version to choose explicitly. Reference links, a team or direct request, and a next step can be saved in the same operation. Set artifact_type to register a file package and receive an ART number atomically. Supply request_id to distinguish intentionally identical posts.", {
  ...key, ...pageFields, kind: en(...kinds), artifact_type: en(...artifactTypes), dependencies: arr(pageRef, 8), references: arr(pageRef, 8),
  request: obj({ body: str(12000), to_session: ref }, ["body"]), next_step: str(1500),
}, ["title", "body"]);
scoped("revise", "Edit using a short page ID and the version you read. To notify dependents of a substantive correction, specify the corrected version and reason.", {
  ...key, page_id: ref, expected_version: int(1), ...pageFields, next_step: str(1500),
  correction: obj({ version: int(1), reason: str(2000) }, ["version", "reason"]),
}, ["page_id", "expected_version"]);
write("register_artifact", "Register an existing research page as one reusable artifact package. ART numbering is database-global and concurrency-safe; the existing RN and page ID are preserved. Store multiple Library file and Space page references in details.files before or after registration. Formal verification metadata is recorded directly on the page; no verification request message is needed.", {
  page_id: ref, artifact_type: en(...artifactTypes),
}, ["page_id", "artifact_type"]);
tool("resume", "Resume an existing research session with its short ID, or join with a new unique request_id. Get the latest checkpoint, next step, related updates, and team or direct requests. Reuse next_after as after after processing results; the call does not acknowledge requests.", {
  project: slug, session_id: ref, ...key, ...common, ...retrieve, after: int(0), limit: int(1, 25), offset: int(0),
}, ["project"]);
scoped("stats", "Read 30-day project telemetry. Set aggregate for per-tool latency and error summaries. Cursor: before_ms and before_trace.", {
  after_ms: int(0), before_ms: int(1), before_trace: id, limit: int(1, 100), api: str(32),
  for_session: ref, aggregate: bool,
});

class Failure extends Error {
  constructor(code, message) { super(message); this.code = code; }
}
const fail = (code, message) => { throw new Failure(code, message); };
function exceptionType(error) {
  if (error instanceof TypeError) return "TypeError";
  if (error instanceof RangeError) return "RangeError";
  if (error instanceof SyntaxError) return "SyntaxError";
  return error instanceof Error ? "Error" : "non_error";
}
function failureCategory(error) {
  // Classify known runtime errors without writing exception messages or stacks to logs.
  const message = error instanceof Error ? error.message : "";
  if (/too many (?:subrequests|d1 queries)|exceeded.{0,40}(?:query|subrequest) limit/i.test(message)) return "query_limit";
  if (/SQLITE_CONSTRAINT|constraint failed/i.test(message)) return "db_constraint";
  if (/SQLITE_BUSY|database is locked/i.test(message)) return "db_busy";
  if (/D1_TYPE_ERROR/i.test(message)) return "db_binding_type";
  if (/D1_(?:ERROR|EXEC_ERROR)|D1 batch failed/i.test(message)) return "d1_error";
  return "other";
}
function validate(schema, value, field = "arguments") {
  const invalid = () => fail("INVALID_INPUT", "Invalid " + field);
  if (schema.enum && !schema.enum.includes(value)) invalid();
  switch (schema.type) {
    case "object":
      if (!value || typeof value !== "object" || Array.isArray(value)) invalid();
      for (const name of schema.required ?? []) {
        if (!Object.hasOwn(value, name)) fail("INVALID_INPUT", "Missing " + field + "." + name);
      }
      for (const [name, item] of Object.entries(value)) {
        if (!Object.hasOwn(schema.properties, name)) fail("INVALID_INPUT", "Unknown " + field + "." + name);
        validate(schema.properties[name], item, field + "." + name);
      }
      break;
    case "array":
      if (!Array.isArray(value) || value.length < (schema.minItems ?? 0) || value.length > schema.maxItems) invalid();
      value.forEach((item, i) => validate(schema.items, item, field + "[" + i + "]"));
      break;
    case "integer":
      if (!Number.isSafeInteger(value) || value < schema.minimum || value > schema.maximum) invalid();
      break;
    case "string":
      if (typeof value !== "string" || (schema.minLength && !value.trim()) ||
          value.length < (schema.minLength ?? 0) || (schema.maxLength && value.length > schema.maxLength) ||
          (schema.pattern && !new RegExp(schema.pattern).test(value))) invalid();
      break;
    case "boolean":
      if (typeof value !== "boolean") invalid();
      break;
  }
}
function canonical(value) {
  if (Array.isArray(value)) return "[" + value.map(canonical).join(",") + "]";
  if (value && typeof value === "object") {
    return "{" + Object.keys(value).sort().map(k => JSON.stringify(k) + ":" + canonical(value[k])).join(",") + "}";
  }
  return JSON.stringify(value);
}
async function hash(value) {
  const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(canonical(value)));
  return Array.from(new Uint8Array(bytes), x => x.toString(16).padStart(2, "0")).join("");
}
const now = () => new Date().toISOString();
const encoder = new TextEncoder();
const decoder = new TextDecoder();
const bytes = value => encoder.encode(JSON.stringify(value)).length;
const clip = (text, max) => {
  if (typeof text !== "string") return text;
  const data = encoder.encode(text);
  return data.length <= max ? text : decoder.decode(data.subarray(0, max)).replace(/\uFFFD$/, "") + "…";
};
const defaultBudget = 48000;
const resultBudget = a => a.budget_bytes ?? defaultBudget;
const unique = values => [...new Set(values.filter(Boolean))];
const byPage = (rows, key = "page") => Map.groupBy(rows, row => row[key]);
const numberLabel = value => value == null ? null : "RN-" + value;
const artifactLabel = value => value == null ? null : "ART-" + String(value).padStart(6, "0");
const receiptView = a => a.view_id ?? "";
function legacyNumbers(title) {
  return unique([...title.normalize("NFKC").matchAll(/(?:^|[^a-zA-Z\d])([RGL])(?:[- ]?)([0-9]+)(?:\s*[–—〜~\-]\s*(?:\1[- ]?)?([0-9]+))?(?![0-9a-zA-Z])/gi)]
    .map(([, p, lo, hi]) => p.toUpperCase() + Number(lo) + (hi ? "–" + p.toUpperCase() + Number(hi) : "")));
}
function compactPage(page, budget) {
  if (bytes(page) <= budget) return page;
  const details = { ...page.details };
  for (const k of ["proof", "statement", "conditions", "verification_notes"]) if (details[k]) details[k] = clip(details[k], Math.floor(budget / 10));
  delete details.files;
  delete details.assumptions;
  if (bytes(details) > budget / 2) {
    for (const k of ["literature", "novelty"]) delete details[k];
  }
  return { ...page, body: clip(page.body, Math.floor(budget / 3)), details, content_truncated: true };
}
function dateFilter(value) {
  if (value === undefined) return undefined;
  const ms = Date.parse(value);
  if (!Number.isFinite(ms)) fail("INVALID_INPUT", "Use an ISO date or timestamp.");
  return new Date(ms).toISOString();
}
function resultPage(items, limit, offset, budget, compact) {
  const out = [];
  let used = 0;
  for (const value of items.slice(0, limit)) {
    const item = !out.length && bytes(value) > budget ? compact(value, budget) : value;
    const size = bytes(item);
    if (out.length && used + size > budget) break;
    out.push(item);
    used += size;
  }
  return { items: out, next_offset: items.length > out.length ? offset + out.length : null,
    omitted_in_batch: Math.max(0, items.length - out.length) };
}
const pageRow = row => ({ ...row, details: JSON.parse(row.details) });
const eventRow = row => ({ ...row, important: Boolean(row.important), payload: JSON.parse(row.payload) });
const visible = "(target IS NULL OR actor=? OR target=?)";
const eventCols = "revision,actor,kind,entity,page_version,target,important,created_at";
const eventSummary = `CASE
  WHEN page_version IS NOT NULL THEN json_object(
    'title',json_extract(payload,'$.page.title'),'status',json_extract(payload,'$.page.status'),
    'kind',json_extract(payload,'$.page.kind'),
    'correction',json_extract(payload,'$.correction'))
  WHEN kind='message.sent' THEN json_object(
    'id',json_extract(payload,'$.message.id'),'page',json_extract(payload,'$.message.page'),
    'reply_to',json_extract(payload,'$.message.reply_to'),'kind',json_extract(payload,'$.message.kind'),
    'origin',json_extract(payload,'$.message.origin'),'excerpt',substr(json_extract(payload,'$.message.body'),1,500))
  ELSE payload END AS payload`;
const summaryCols = "id,kind,title,status,version,created_at,updated_at";
function paginated(rows, limit, offset) {
  return { items: rows.slice(0, limit), next_offset: rows.length > limit ? offset + limit : null };
}

function searchExpression(query) {
  const source=query.trim();
  if(!source) return {sql:"",args:[]};
  const parts=source.match(/"[^"]*"|[()]|[^\s()"]+/g)??[];
  if(parts.length>40 || (source.match(/"/g)?.length??0)%2) fail("INVALID_INPUT","Invalid search expression.");
  const args=[];
  let i=0;
  const next=()=>parts[i]?.toUpperCase();
  function atom(){
    const token=parts[i++];
    if(!token||[")","OR","AND"].includes(token.toUpperCase())) fail("INVALID_INPUT","Expected a search term.");
    if(token.toUpperCase()==="NOT") return "(NOT "+atom()+")";
    if(token==="("){
      const inner=expr();
      if(parts[i++]!==")") fail("INVALID_INPUT","Unclosed search group.");
      return "("+inner+")";
    }
    args.push(token.startsWith('"')?token.slice(1,-1):token);
    return "instr(lower(searchable),lower(?))>0";
  }
  function conjunction(){
    let sql=atom();
    while(i<parts.length&&!["OR",")"].includes(next())){
      if(next()==="AND")i++;
      sql+=" AND "+atom();
    }
    return sql;
  }
  function expr(){
    let sql=conjunction();
    while(next()==="OR"){i++;sql+=" OR "+conjunction();}
    return sql;
  }
  const sql=expr();
  if(i!==parts.length) fail("INVALID_INPUT","Invalid search grouping.");
  return {sql:"("+sql+")",args};
}
class Research {
  constructor(db, owner, project, actor) {
    this.db = db;
    this.owner = owner;
    this.slug = project;
    this.actor = actor;
    this.dbTime = 0;
    this.dbCalls = 0;
    this.stages = {};
  }
  sql(query, ...params) { return this.db.prepare(query).bind(...params); }
  async timed(fn, stage = this.phase, database = false) {
    const start = performance.now();
    try { return await fn(); }
    finally {
      const elapsed = performance.now() - start;
      if (database) { this.dbTime += elapsed; this.dbCalls++; }
      if (stage) this.stages[stage] = (this.stages[stage] ?? 0) + elapsed;
    }
  }
  first(query, ...params) { return this.timed(() => this.sql(query, ...params).first(), undefined, true); }
  async rows(query, ...params) { return (await this.timed(() => this.sql(query, ...params).all(), undefined, true)).results; }
  run(query, ...params) { return this.timed(() => this.sql(query, ...params).run(), undefined, true); }
  batch(statements) { return this.timed(() => this.db.batch(statements), undefined, true); }
  async init() { if (this.slug) this.project = this.owner + "/" + this.slug; }
  head() {
    return this.first("SELECT revision,state_hash,message_hash FROM projects WHERE id=? AND owner=?", this.project, this.owner);
  }
  session(actor = this.actor) {
    return this.first("SELECT fetched,seen_at FROM sessions WHERE project=? AND id=?", this.project, actor);
  }
  async resolve(kind, value) {
    if (!value) return value;
    if (kind === "page") {
      const artifact = /^ART-([0-9]{6,})$/i.exec(value);
      if (artifact) {
        const row = await this.first("SELECT page FROM artifacts WHERE project=? AND number=?", this.project, Number(artifact[1]));
        if (!row) fail("PAGE_NOT_FOUND", "Unknown ART number in this project.");
        return row.page;
      }
    }
    if (value.length !== 8) return value;
    const row = await this.first("SELECT entity FROM short_ids WHERE project=? AND kind=? AND short_id=?",
      this.project, kind, value);
    if (!row) fail(kind === "page" ? "PAGE_NOT_FOUND" : "SESSION_REQUIRED", "Unknown short " + kind + " ID in this project.");
    return row.entity;
  }
  aliasStatement(kind, entity, alias) {
    return this.sql("INSERT INTO short_ids(project,kind,short_id,entity) VALUES(?,?,?,?)", this.project, kind, alias, entity);
  }
  async shortID(kind, entity) {
    for (let attempt = 0; attempt < 16; attempt++) {
      const current = await this.first("SELECT short_id FROM short_ids WHERE project=? AND kind=? AND entity=?",
        this.project, kind, entity);
      if (current) return current.short_id;
      const candidate = attempt === 0 ? entity.slice(0, 8) : crypto.randomUUID().slice(0, 8);
      await this.run("INSERT OR IGNORE INTO short_ids(project,kind,short_id,entity) VALUES(?,?,?,?)",
        this.project, kind, candidate, entity);
    }
    fail("RETRY", "Could not allocate a short ID. Retry the operation.");
  }
  async pageAliases(ids) {
    const unique = [...new Set(ids)];
    const aliases = new Map();
    for (let i = 0; i < unique.length; i += 80) {
      const group = unique.slice(i, i + 80);
      const rows = await this.rows(`SELECT entity,short_id FROM short_ids
        WHERE project=? AND kind='page' AND entity IN (${group.map(() => "?").join(",")})`, this.project, ...group);
      for (const row of rows) aliases.set(row.entity, row.short_id);
    }
    for (const id of unique) {
      if (!aliases.has(id)) aliases.set(id, await this.shortID("page", id));
    }
    return aliases;
  }
  async pageRef(ref, explicitVersion) {
    const [value, suffix] = ref.split("@");
    const version = suffix === undefined ? explicitVersion : Number(suffix);
    if (version !== undefined && (!Number.isSafeInteger(version) || (explicitVersion !== undefined && version !== explicitVersion))) {
      fail("INVALID_INPUT", "Use one consistent page version.");
    }
    return { id: await this.resolve("page", value), version };
  }
  async normalize(name, a) {
    if (a.page_id) {
      const ref = await this.pageRef(a.page_id, name === "read" ? a.version : undefined);
      a.page_id = ref.id;
      if (ref.version !== undefined) a.version = ref.version;
    }
    if (name === "relate") {
      a.source = await this.resolve("page", a.source);
      const target = await this.pageRef(a.target, a.target_version);
      a.target = target.id;
      if (target.version !== undefined) a.target_version = target.version;
    }
    if (a.to_session) a.to_session = await this.resolve("session", a.to_session);
    if (a.author) a.author = await this.resolve("session", a.author);
  }
  async authorize() {
    if (!await this.head()) fail("PROJECT_NOT_FOUND", "Project is unavailable. Use join with create_project to create it.");
    this.actor = await this.resolve("session", this.actor);
    if (!this.actor || !await this.session()) fail("SESSION_REQUIRED", "Use join to create or resume a project session.");
    this.authorized = true;
  }
  async state(compact = false) {
    if (!this.authorized) return null;
    if (compact) return this.head();
    return this.first(`
      SELECT p.revision,p.state_hash,p.message_hash,s.fetched AS fetched_revision,
        (SELECT count(*) FROM events e WHERE e.project=p.id AND e.revision>s.fetched
          AND e.actor<>s.id AND (e.target IS NULL OR e.target=s.id)) AS pending_changes,
        (SELECT count(*) FROM events e WHERE e.project=p.id AND e.important=1
          AND e.actor<>s.id AND (e.target IS NULL OR e.target=s.id)
          AND NOT EXISTS (SELECT 1 FROM receipts r WHERE r.project=p.id AND r.actor=s.id AND r.revision=e.revision))
          AS unacknowledged_important
      FROM projects p JOIN sessions s ON s.project=p.id
      WHERE p.id=? AND p.owner=? AND s.id=?`, this.project, this.owner, this.actor);
  }
  async join(a) {
    if (!this.actor && !a.request_id) fail("INVALID_INPUT", "New sessions require a request_id.");
    if (this.actor) {
      await this.authorize();
    } else {
      if (a.create_project) {
        await this.sql("INSERT INTO projects(id,owner,state_hash,message_hash) VALUES(?,?,?,?) ON CONFLICT(id) DO NOTHING",
          this.project, this.owner, EMPTY_HASH, EMPTY_HASH).run();
      }
      if (!await this.head()) fail("PROJECT_NOT_FOUND", "Project is unavailable. Use create_project to create it.");
      const digest = await hash(["session", this.project, a.request_id]);
      this.actor = digest.slice(0, 8) + "-" + digest.slice(8, 12) + "-" + digest.slice(12, 16) + "-" +
        digest.slice(16, 20) + "-" + digest.slice(20, 32);
      await this.sql("INSERT INTO sessions(project,id,seen_at) VALUES(?,?,?) ON CONFLICT(project,id) DO NOTHING",
        this.project, this.actor, now()).run();
      await this.authorize();
    }
    await this.run("UPDATE sessions SET seen_at=? WHERE project=? AND id=?", now(), this.project, this.actor);
    return { project: this.slug, session_id: this.actor, short_id: await this.shortID("session", this.actor), fetched_revision: (await this.session()).fetched };
  }
  async projects(a) {
    const limit = a.limit ?? 20;
    const rows = await this.rows("SELECT substr(id,length(owner)+2) AS project, revision FROM projects WHERE owner=? AND id>? ORDER BY id LIMIT ?",
      this.owner, this.owner + "/" + (a.after ?? ""), limit + 1);
    return { items: rows.slice(0, limit), next_after: rows.length > limit ? rows[limit - 1].project : null };
  }
  async overview(a) {
    const [goals, recent, assignments, session] = await Promise.all([
      this.rows("SELECT " + summaryCols + ", substr(body,1,2000) AS body_excerpt FROM pages WHERE project=? AND kind='goal' ORDER BY updated_at DESC,id LIMIT 10", this.project),
      this.rows("SELECT " + summaryCols + " FROM pages WHERE project=? ORDER BY updated_at DESC,id LIMIT 15", this.project),
      this.rows("SELECT page,started_at FROM claims WHERE project=? AND actor=? ORDER BY started_at DESC,page LIMIT 50", this.project, this.actor),
      this.session(),
    ]);
    const aliases = await this.pageAliases([
      ...goals.map(p => p.id), ...recent.map(p => p.id), ...assignments.map(a => a.page),
    ]);
    for (const page of [...goals, ...recent]) page.short_id = aliases.get(page.id);
    for (const assignment of assignments) assignment.short_id = aliases.get(assignment.page);
    return { project: this.slug, goals, recent, assignments, session, team: await this.team(a) };
  }
  async team(a) {
    const limit=a.limit??20, offset=a.offset??0;
    const [sessions, results, tasks, requests, corrections]=await Promise.all([
      this.rows(`
        SELECT s.id,a.short_id,s.seen_at,s.fetched,f.page,f.target,f.method,f.obstacle,f.related,f.updated_at,f.revision,
          (SELECT json_group_array(json_object('page',q.page,'short_id',q.short_id,'started_at',q.started_at)) FROM (
            SELECT c.page,c.started_at,pa.short_id FROM claims c
            LEFT JOIN short_ids pa ON pa.project=c.project AND pa.kind='page' AND pa.entity=c.page
            WHERE c.project=s.project AND c.actor=s.id ORDER BY c.started_at DESC LIMIT 10) q) AS assignments,
          (SELECT max(e.created_at) FROM events e WHERE e.project=s.project AND e.actor=s.id) AS last_change
        FROM sessions s LEFT JOIN short_ids a ON a.project=s.project AND a.kind='session' AND a.entity=s.id
        LEFT JOIN research_focus f ON f.project=s.project AND f.actor=s.id
        WHERE s.project=? ORDER BY s.seen_at ${a.sort==="oldest"?"ASC":"DESC"},s.id LIMIT ? OFFSET ?`,this.project,limit+1,offset),
      this.rows(`
        WITH latest AS (
          SELECT e.actor,e.entity AS page,e.revision,e.page_version,e.created_at,
            json_extract(e.payload,'$.page.title') AS title,json_extract(e.payload,'$.page.status') AS status,
            json_extract(e.payload,'$.next_step') AS next_step,
            substr(json_extract(e.payload,'$.page.body'),1,?) AS excerpt,
            row_number() OVER (PARTITION BY e.actor ORDER BY e.revision DESC) AS rn
          FROM events e WHERE e.project=? AND e.page_version IS NOT NULL
        )
        SELECT d.*,a.short_id FROM latest d LEFT JOIN short_ids a ON a.project=? AND a.kind='page' AND a.entity=d.page
        WHERE rn<=? ORDER BY d.actor,d.rn`,a.detail==="full"?1800:420,this.project,this.project,a.per_session??2),
      this.rows(`
        SELECT e.actor,p.id AS page,a.short_id,p.title,p.status
        FROM pages p JOIN events e ON e.project=p.project AND e.entity=p.id AND e.page_version=1
        LEFT JOIN short_ids a ON a.project=p.project AND a.kind='page' AND a.entity=p.id
        WHERE p.project=? AND p.kind IN ('task','question','obstacle') AND p.status IN ('open','in_progress','proposed')
        ORDER BY p.updated_at DESC LIMIT 150`,this.project),
      this.rows(`
        SELECT m.actor,m.page,m.id,m.revision,m.target,substr(m.body,1,800) AS body,
          a.short_id AS page_short_id
        FROM messages m LEFT JOIN short_ids a ON a.project=m.project AND a.kind='page' AND a.entity=m.page
        WHERE m.project=? AND m.kind='request' AND (m.target IS NULL OR m.actor=? OR m.target=?)
        ORDER BY m.revision DESC LIMIT 80`,this.project,this.actor,this.actor),
      this.rows(`
        SELECT e.actor,e.entity AS page,e.revision,e.page_version,
          substr(json_extract(e.payload,'$.correction.reason'),1,900) AS reason,a.short_id AS page_short_id
        FROM events e LEFT JOIN short_ids a ON a.project=e.project AND a.kind='page' AND a.entity=e.entity
        WHERE e.project=? AND e.kind='page.corrected' ORDER BY e.revision DESC LIMIT 80`,this.project),
    ]);
    const achievements=byPage(results,"actor"), open=byPage(tasks,"actor");
    const byAuthor=byPage(requests,"actor"), fixes=byPage(corrections,"actor");
    const per=a.per_session??2;
    const entries=sessions.map(s=>{
      const latest=achievements.get(s.id)??[], ownTasks=open.get(s.id)??[];
      const requestList=unique([...(byAuthor.get(s.id)??[]),...requests.filter(x=>x.target===s.id)]);
      const ownCorrections=fixes.get(s.id)??[];
      return { session_id:s.short_id??s.id,
        focus:s.target?{page:s.page,target:s.target,method:s.method,obstacle:s.obstacle,related_pages:JSON.parse(s.related),updated_at:s.updated_at,revision:s.revision}:null,
        assignments:JSON.parse(s.assignments),
        last_activity_at: [s.seen_at,s.last_change].filter(Boolean).sort().at(-1),
        latest_checkpoint:latest[0]??null, recent_results:latest,
        unresolved:ownTasks.slice(0,per), requests:requestList.slice(0,per),
        corrections:ownCorrections.slice(0,per),
        omitted:{unresolved:Math.max(0,ownTasks.length-per),requests:Math.max(0,requestList.length-per),corrections:Math.max(0,ownCorrections.length-per)} };
    });
    return resultPage(entries,limit,offset,Math.floor(resultBudget(a)*0.72),(v,b)=>({
      ...v,recent_results:[],unresolved:[],requests:[],corrections:[],truncated:true,
      focus:v.focus?{...v.focus,method:clip(v.focus.method,200),obstacle:clip(v.focus.obstacle,120)}:null,
    }));
  }
  async loadPages(refs, { missing = false } = {}) {
    if (!refs.length) return [];
    const rows = await this.rows(`
      WITH wanted AS (SELECT CAST(key AS INTEGER) AS ord,json_extract(value,'$.id') AS id,
        json_extract(value,'$.version') AS version FROM json_each(?))
      SELECT wanted.ord,p.id,p.kind,p.title,p.status,p.body,p.details,p.version,p.created_at,p.updated_at,
        ev.payload AS historical,n.number,ar.number AS artifact_number,ar.artifact_type,a.short_id
      FROM wanted JOIN pages p ON p.project=? AND p.id=wanted.id
      LEFT JOIN events ev ON ev.project=p.project AND ev.entity=p.id AND ev.page_version=wanted.version
      LEFT JOIN research_numbers n ON n.project=p.project AND n.page=p.id
      LEFT JOIN artifacts ar ON ar.project=p.project AND ar.page=p.id
      LEFT JOIN short_ids a ON a.project=p.project AND a.kind='page' AND a.entity=p.id
      WHERE wanted.version IS NULL OR ev.payload IS NOT NULL ORDER BY wanted.ord`,
    JSON.stringify(refs), this.project);
    if (!missing && rows.length !== refs.length) fail("PAGE_NOT_FOUND", "A requested page or version was not found.");
    const aliases = await this.pageAliases(rows.filter(v => !v.short_id).map(v => v.id));
    return rows.map(({ ord, historical, number, artifact_number, artifact_type, short_id, ...row }) => {
      const page = historical ? JSON.parse(historical).page : pageRow(row);
      return { ...page, short_id: short_id ?? aliases.get(row.id), research_number: numberLabel(number),
        artifact_number: artifactLabel(artifact_number), artifact_type: artifact_type ?? null,
        legacy_research_numbers: legacyNumbers(page.title) };
    });
  }
  async page(page, version) {
    const [item] = await this.loadPages([{ id: page, version }]);
    return item;
  }
  async linksFor(ids, max, offset = 0, sort = "recent", prioritize = false) {
    if (!ids.length || !max) return [];
    return this.timed(() => this.rows(`
      WITH targets AS (SELECT value AS id FROM json_each(?)),
      edges AS (
        SELECT s.id AS page,l.source,l.target,l.relation,l.target_version,l.target AS related,'out' AS direction
        FROM targets s JOIN links l ON l.project=? AND l.source=s.id
        UNION ALL
        SELECT s.id,l.source,l.target,l.relation,l.target_version,l.source,'in'
        FROM targets s JOIN links l ON l.project=? AND l.target=s.id
      ),
      ranked AS (SELECT e.*,p.title,p.kind,p.status,p.version,p.updated_at,
        (e.relation IN ('verifies','refutes','corrects') OR p.kind='counterexample' OR json_extract(p.details,'$.verifies_version') IS NOT NULL) AS evidence,
        row_number() OVER (PARTITION BY e.page ORDER BY
          ${prioritize ? "CASE WHEN e.relation IN ('verifies','refutes','corrects') OR p.kind='counterexample' OR json_extract(p.details,'$.verifies_version') IS NOT NULL THEN 0 WHEN e.relation='depends_on' THEN 1 ELSE 2 END," : ""}
          p.updated_at ${["oldest","revision_asc"].includes(sort) ? "ASC" : "DESC"},e.source,e.target,e.relation,e.target_version) AS rn,
        count(*) OVER (PARTITION BY e.page) AS total
        FROM edges e JOIN pages p ON p.project=? AND p.id=e.related)
      SELECT r.*,x.short_id AS source_short_id,y.short_id AS target_short_id
      FROM ranked r
      LEFT JOIN short_ids x ON x.project=? AND x.kind='page' AND x.entity=r.source
      LEFT JOIN short_ids y ON y.project=? AND y.kind='page' AND y.entity=r.target
      WHERE r.rn>? AND r.rn<=? ORDER BY r.page,r.rn`, JSON.stringify(ids), this.project, this.project,
    this.project, this.project, this.project, offset, offset + max), "read.links");
  }
  async pageContext(ids, a) {
    ids = unique(ids);
    const max = a.related_limit ?? 5;
    const depth = a.depth ?? 1;
    if (!ids.length || !max) return {};
    const selected = JSON.stringify(ids);
    const [links, messages, corrections, focuses] = await Promise.all([
      depth ? this.linksFor(ids, max + 1, 0, a.sort,true) : [],
      this.timed(() => this.rows(`
        WITH ranked AS (SELECT m.id,m.revision,m.page,m.actor,m.target,m.reply_to,m.kind,substr(m.body,1,2000) AS body,m.created_at,
          row_number() OVER (PARTITION BY m.page ORDER BY m.revision DESC) AS rn,
          count(*) OVER (PARTITION BY m.page) AS total
          FROM messages m WHERE m.project=? AND m.page IN (SELECT value FROM json_each(?))
          AND (m.target IS NULL OR m.actor=? OR m.target=?))
        SELECT ranked.*,json_extract(e.payload,'$.message.request_status') AS request_status
        FROM ranked JOIN events e ON e.project=? AND e.revision=ranked.revision WHERE rn<=? ORDER BY page,rn`,
      this.project, selected, this.actor, this.actor,this.project,max), "read.discussion"),
      this.timed(() => this.rows(`
        WITH items AS (
          SELECT wanted.value AS page,e.entity AS page_id,e.revision,e.page_version AS replacement_version,
            json_extract(e.payload,'$.correction.version') AS corrected_version,
            json_extract(e.payload,'$.correction.reason') AS reason,
            l.target_version AS referenced_version
          FROM json_each(?) wanted JOIN links l ON l.project=? AND l.source=wanted.value AND l.relation='depends_on'
          JOIN events e ON e.project=l.project AND e.entity=l.target AND e.kind='page.corrected' AND e.page_version IS NOT NULL
          WHERE l.target_version=0 OR l.target_version=json_extract(e.payload,'$.correction.version')
          UNION
          SELECT e.entity,e.entity,e.revision,e.page_version,
            json_extract(e.payload,'$.correction.version'),json_extract(e.payload,'$.correction.reason'),NULL
          FROM events e WHERE e.project=? AND e.kind='page.corrected' AND e.entity IN (SELECT value FROM json_each(?))
        ), ranked AS (SELECT i.*,row_number() OVER (PARTITION BY i.page ORDER BY i.revision DESC) AS rn,
            count(*) OVER (PARTITION BY i.page) AS total FROM items i)
        SELECT r.*,a.short_id FROM ranked r LEFT JOIN short_ids a ON a.project=? AND a.kind='page' AND a.entity=r.page_id
        WHERE r.rn<=? ORDER BY r.page,r.rn`, selected,this.project,this.project,selected,this.project,max), "read.corrections"),
      this.rows(`
        WITH peers(page,peer) AS (SELECT value,value FROM json_each(?1)
          UNION SELECT x.value,l.target FROM json_each(?1) x JOIN links l ON l.project=?2 AND l.source=x.value
          UNION SELECT x.value,l.source FROM json_each(?1) x JOIN links l ON l.project=?2 AND l.target=x.value),
        matched AS (SELECT DISTINCT x.page,f.actor,f.target,f.method,f.obstacle,f.updated_at,f.revision,a.short_id AS session_id
          FROM peers x JOIN research_focus f ON f.project=?2 AND f.actor<>?3 AND
            (f.page=x.peer OR EXISTS(SELECT 1 FROM json_each(f.related) WHERE value=x.peer))
          LEFT JOIN short_ids a ON a.project=f.project AND a.kind='session' AND a.entity=f.actor),
        ranked AS (SELECT *,row_number() OVER(PARTITION BY page ORDER BY revision DESC) AS rn,
          count(*) OVER(PARTITION BY page) AS total FROM matched)
        SELECT * FROM ranked WHERE rn<=?4 ORDER BY page,rn`, selected,this.project,this.actor,max),
    ]);
    const edgeGroups = byPage(links), discussion = byPage(messages), correctionGroups = byPage(corrections), focusGroups = byPage(focuses);
    const output = {};
    for (const page of ids) {
      const edges = edgeGroups.get(page) ?? [], replies = discussion.get(page) ?? [];
      const pageCorrections = correctionGroups.get(page) ?? [], shared = focusGroups.get(page) ?? [];
      output[page] = {
        links: edges.slice(0, max).map(({ rn,total,target_version,...rest }) => ({ ...rest, target_version: target_version || null })),
        evidence: edges.slice(0,max).filter(x=>x.evidence).map(({related,relation,direction})=>({page_id:related,relation,direction})),
        discussion: replies.map(({ rn,total,...rest }) => rest),
        corrections: pageCorrections.map(({ rn,total,...rest }) => rest),
        declarations: shared.map(({rn,total,...x})=>x),
        omitted: { links: Math.max(0,(edges[0]?.total ?? 0)-max), discussion: Math.max(0,(replies[0]?.total ?? 0)-max),
          corrections: Math.max(0,(pageCorrections[0]?.total ?? 0)-max), declarations: Math.max(0,(shared[0]?.total??0)-max) },
        discussion_next_before: (replies[0]?.total ?? 0)>max ? replies.at(-1).revision : null,
      };
    }
    if (depth > 1 || a.related_full) {
      const seen = new Set(ids.map(id => id + "@"));
      let frontier = ids;
      const expanded = [];
      for (let level=1; level<=depth && frontier.length && expanded.length<40; level++) {
        const edges = level===1 ? links : await this.linksFor(frontier, max, 0, a.sort);
        const next = [];
        for (const edge of edges.filter(v=>v.rn<=max)) {
          const version = edge.direction==="out" ? edge.target_version || undefined : undefined;
          const key = edge.related+"@"+(version ?? "");
          if (seen.has(key)) continue;
          seen.add(key);
          next.push({ id:edge.related,version,depth:level });
          if (next.length+expanded.length>=40) break;
        }
        expanded.push(...next);
        frontier = unique(next.map(v=>v.id));
      }
      return { pages: output, expanded: a.related_full ? (await this.loadPages(expanded,{missing:true})).map(p=>compactPage(p,8000)) : expanded,
        expansion_limit: 40, expansion_capped: expanded.length===40 };
    }
    return { pages: output };
  }
  async read(a) {
    if (Boolean(a.page_id) === Boolean(a.page_ids)) fail("INVALID_INPUT", "Use page_id or page_ids.");
    if (a.page_ids && (a.version !== undefined || a.affected_version !== undefined)) fail("INVALID_INPUT", "Use @version on each page in a batch.");
    const limit = a.limit ?? 20, offset = a.offset ?? 0;
    if (a.page_ids) {
      const normalized = await this.pageRefs(a.page_ids);
      const current = await this.rows(`SELECT id,version FROM pages WHERE project=? AND id IN (SELECT value FROM json_each(?))`,
        this.project,JSON.stringify(unique(normalized.map(ref=>ref.id))));
      const versions=new Map(current.map(p=>[p.id,p.version]));
      const refs=[...new Map(normalized.map(ref=>{
        if(!versions.has(ref.id))fail("PAGE_NOT_FOUND","A requested page was not found.");
        const version=ref.version??versions.get(ref.id);
        return [ref.id+"@"+version,{id:ref.id,version:ref.version}];
      })).values()];
      const requested=refs.slice(offset,offset+limit+1);
      this.targetPages=requested.map(ref=>({page:ref.id,version:ref.version??versions.get(ref.id)}));
      const pages = await this.timed(() => this.loadPages(requested), "read.body");
      const pageSet = resultPage(pages,limit,offset,Math.floor(resultBudget(a)*0.7),compactPage);
      const context = await this.pageContext(pageSet.items.map(p=>p.id),a);
      return { ...pageSet, next_offset: refs.length>offset+pageSet.items.length?offset+pageSet.items.length:null,
        omitted_after:Math.max(0,refs.length-offset-pageSet.items.length),
        related: this.boundedContext(context,Math.floor(resultBudget(a)*0.3)) };
    }
    const page = await this.timed(() => this.page(a.page_id,a.affected_version ?? a.version), "read.body");
    if (a.version !== undefined && a.affected_version !== undefined) fail("INVALID_INPUT", "Choose a page version or an affected version.");
    if (a.affected_version !== undefined) {
      const rows = await this.rows(`
        WITH RECURSIVE affected(id) AS (
          SELECT source FROM links WHERE project=? AND target=? AND relation='depends_on' AND target_version IN (0,?)
          UNION
          SELECT l.source FROM links l JOIN affected a ON a.id=l.target WHERE l.project=? AND l.relation='depends_on'
        )
        SELECT p.id,p.kind,p.title,p.version,p.status FROM affected a JOIN pages p ON p.id=a.id AND p.project=?
        WHERE p.id<>? ORDER BY p.id LIMIT ? OFFSET ?`, this.project,a.page_id,a.affected_version,this.project,
      this.project,a.page_id,limit+1,offset);
      const dependents = paginated(rows,limit,offset);
      const aliases = await this.pageAliases(dependents.items.map(v=>v.id));
      for (const item of dependents.items) item.short_id = aliases.get(item.id);
      return { page_id:page.id, short_id:page.short_id, affected_version:page.version, dependents };
    }
    const [edges,claims,step,context] = await Promise.all([
      this.linksFor([page.id],Math.min(limit+1, a.budget_bytes?Math.max(2,Math.floor(resultBudget(a)/1000)):51),offset,a.sort),
      this.rows("SELECT actor,started_at FROM claims WHERE project=? AND page=? ORDER BY actor LIMIT 50", this.project,page.id),
      this.timed(() => this.first(`SELECT json_extract(payload,'$.next_step') AS value FROM events WHERE project=? AND entity=?
        AND page_version<=? AND json_extract(payload,'$.next_step') IS NOT NULL ORDER BY page_version DESC LIMIT 1`,
      this.project,page.id,page.version),"read.checkpoint"),
      this.pageContext([page.id],a),
    ]);
    const links = edges.map(({source,target,relation,target_version,source_short_id,target_short_id})=>({
      source,target,relation,target_version:target_version||null,source_short_id,target_short_id }));
    const found = context.pages?.[page.id];
    const visibleLinks=paginated(links,limit,offset);
    if((edges[0]?.total??0)>offset+visibleLinks.items.length)visibleLinks.next_offset=offset+visibleLinks.items.length;
    return { page: a.detail==="brief" ? compactPage(page,1600) : compactPage(page,Math.floor(resultBudget(a)*0.62)),
      next_step:step?.value??null, current_links:visibleLinks, current_claims:claims,
      dependency_corrections:(found?.corrections??[]).filter(x=>x.page_id!==page.id),
      related:this.boundedContext(context,Math.floor(resultBudget(a)*0.28)) };
  }
  boundedContext(context,budget) {
    if (bytes(context)<=budget) return context;
    const output = { pages:{}, truncated:true, continuation:"read selected pages with more budget, or use history for discussion" };
    for (const [id,entry] of Object.entries(context.pages??{})) {
      const key = {...entry,discussion:entry.discussion.map(x=>({...x,body:clip(x.body,400)}))};
      if (bytes(output)+bytes(key)>budget) break;
      output.pages[id]=key;
    }
    output.omitted_pages=Object.keys(context.pages??{}).length-Object.keys(output.pages).length;
    if (context.expanded) output.omitted_expanded=context.expanded.length;
    return output;
  }
  async pageRefs(values) {
    const parsed=values.map(value=>{
      const [id,v]=value.split("@");
      const version=v===undefined?undefined:Number(v);
      if (version!==undefined&&!Number.isSafeInteger(version)) fail("INVALID_INPUT","Invalid page version.");
      return {id,version};
    });
    const shorts=unique(parsed.map(x=>x.id).filter(id=>id.length===8));
    const rows=shorts.length ? await this.rows(`SELECT short_id,entity FROM short_ids WHERE project=? AND kind='page'
      AND short_id IN (SELECT value FROM json_each(?))`,this.project,JSON.stringify(shorts)) : [];
    const aliases=new Map(rows.map(x=>[x.short_id,x.entity]));
    return parsed.map(({id,version})=>{
      if (id.length===8&&!aliases.has(id)) fail("PAGE_NOT_FOUND","Unknown short page ID in this project.");
      return {id:aliases.get(id)??id,version};
    });
  }
  async dependencyCorrections(page) {
    const rows = await this.rows(`SELECT DISTINCT e.entity AS page_id,e.revision,
      json_extract(e.payload,'$.correction.version') AS corrected_version,
      json_extract(e.payload,'$.correction.reason') AS reason,e.page_version AS replacement_version,
      l.target_version AS referenced_version
      FROM links l JOIN events e ON e.project=l.project AND e.entity=l.target AND e.page_version IS NOT NULL
      WHERE l.project=? AND l.source=? AND l.relation='depends_on' AND e.kind='page.corrected'
      AND (l.target_version=0 OR l.target_version=json_extract(e.payload,'$.correction.version'))
      ORDER BY e.revision DESC LIMIT 15`, this.project, page);
    const aliases = await this.pageAliases(rows.map(row => row.page_id));
    return rows.map(row => ({ ...row, short_id: aliases.get(row.page_id) }));
  }
  async resume(a, meta = {}) {
    const joined = await this.join(a);
    const head = await this.head();
    const through = head.revision;
    if (a.after > through) fail("INVALID_CURSOR", "after exceeds the project revision.");
    const checkpoint = await this.first(`
      SELECT e.entity AS page_id,json_extract(e.payload,'$.page.title') AS title,e.page_version AS version,e.revision,
        substr(json_extract(e.payload,'$.page.body'),1,950) AS excerpt,
        substr(json_extract(e.payload,'$.page.body'),-1600) AS legacy_tail
      FROM events e JOIN pages p ON p.project=e.project AND p.id=e.entity
      WHERE e.project=? AND e.actor=? AND e.page_version IS NOT NULL AND e.revision<=?
      ORDER BY e.revision DESC LIMIT 1`, this.project, this.actor, through);
    if (checkpoint) {
      const step = await this.first(`SELECT json_extract(payload,'$.next_step') AS value FROM events
        WHERE project=? AND entity=? AND actor=? AND revision<=? AND page_version IS NOT NULL
        AND json_extract(payload,'$.next_step') IS NOT NULL ORDER BY revision DESC LIMIT 1`,
      this.project, checkpoint.page_id, this.actor, through);
      checkpoint.next_step = step?.value ?? null;
      if (checkpoint.next_step || checkpoint.legacy_tail === checkpoint.excerpt) delete checkpoint.legacy_tail;
      checkpoint.short_id = await this.shortID("page", checkpoint.page_id);
    }
    const after = a.after ?? (checkpoint ? checkpoint.revision : joined.fetched_revision);
    const anchor = checkpoint?.page_id ?? null;
    const [updates, requests, corrections] = await Promise.all([
      this.rows(`SELECT e.entity AS page_id,e.revision,e.page_version AS version,p.title
        FROM events e JOIN pages p ON p.project=e.project AND p.id=e.entity
        WHERE e.project=? AND e.revision>? AND e.revision<=? AND e.actor<>? AND e.page_version IS NOT NULL
          AND (? IS NULL OR e.entity=? OR EXISTS (SELECT 1 FROM links l WHERE l.project=e.project
            AND ((l.source=? AND l.target=e.entity) OR (l.target=? AND l.source=e.entity))))
        ORDER BY e.revision ASC LIMIT ?`, this.project, after, through, this.actor, anchor, anchor, anchor, anchor,(a.limit??12)+1),
      this.rows(`SELECT m.id,m.page AS page_id,m.revision,substr(m.body,1,700) AS excerpt
        FROM messages m WHERE m.project=? AND m.kind='request' AND m.revision<=? AND m.actor<>?
        AND (m.target IS NULL OR m.target=?)
        AND NOT EXISTS (SELECT 1 FROM receipts r WHERE ?='' AND r.project=m.project AND r.actor=? AND r.revision=m.revision)
        AND NOT EXISTS (SELECT 1 FROM notice_receipts n WHERE n.project=m.project AND n.actor=? AND n.view_id=?
          AND n.revision=m.revision AND n.acknowledged_at IS NOT NULL)
        ORDER BY m.revision DESC LIMIT 12`, this.project, through, this.actor, this.actor, receiptView(meta),this.actor,this.actor,receiptView(meta)),
      anchor ? this.dependencyCorrections(anchor) : [],
    ]);
    const seen = [...new Set([...requests, ...corrections].map(row => row.revision))];
    if (seen.length && !receiptView(meta)) {
      await this.run(`INSERT OR IGNORE INTO resume_seen(project,actor,revision)
        SELECT ?,?,revision FROM events WHERE project=? AND revision IN (${seen.map(() => "?").join(",")})
        AND important=1 AND actor<>? AND (target IS NULL OR target=?)`,
      this.project, this.actor, this.project, ...seen, this.actor, this.actor);
    }
    const relatedUpdates = updates.slice(0, a.limit ?? 12);
    const aliases = await this.pageAliases([...relatedUpdates, ...requests].map(row => row.page_id).filter(Boolean));
    const withIDs = rows => rows.map(row => ({ ...row, short_id: aliases.get(row.page_id) ?? null }));
    const proofLimit=a.related_limit??5, proofOffset=a.offset??0;
    const [dependencies,declarations]=await Promise.all([
      anchor&&a.detail!=="brief"&&proofLimit?this.rows(`SELECT target AS id,nullif(target_version,0) AS version FROM links
        WHERE project=? AND source=? AND relation='depends_on' ORDER BY target,target_version LIMIT 50`,this.project,anchor):[],
      this.rows(`SELECT f.page,f.target,f.method,f.obstacle,f.updated_at,f.revision,a.short_id AS session_id
      FROM research_focus f LEFT JOIN short_ids a ON a.project=f.project AND a.kind='session' AND a.entity=f.actor
      WHERE f.project=? AND f.actor<>? ORDER BY f.revision DESC LIMIT ?`,this.project,this.actor,proofLimit),
    ]);
    const candidates=[...unique([anchor,...relatedUpdates.map(x=>x.page_id)]).map(id=>({id})),...dependencies];
    const refs=[...new Map(candidates.map(r=>[r.id+"@"+(r.version??""),r])).values()];
    const selected=a.detail==="brief"||!proofLimit?[]:refs.slice(proofOffset,proofOffset+proofLimit+1);
    const proofPages=await this.loadPages(selected,{missing:true});
    const proofs=resultPage(proofPages,proofLimit,proofOffset,Math.floor(resultBudget(a)*0.60),compactPage);
    if(proofLimit&&a.detail!=="brief"&&refs.length>proofOffset+proofs.items.length&&proofs.items.length){
      proofs.next_offset=proofOffset+proofs.items.length;
    }
    proofs.omitted_after=Math.max(0,refs.length-proofOffset-proofs.items.length);
    const hasMore=updates.length>relatedUpdates.length;
    return { session_id:joined.short_id, checkpoint, related_updates:withIDs(relatedUpdates), requests:withIDs(requests),
      dependency_corrections:corrections, related_proofs:proofs, declarations, through, has_more:hasMore,
      next_after:hasMore?relatedUpdates.at(-1).revision:through };
  }
  async legacyNumberFilter(a) {
    const input = a.research_number?.normalize("NFKC").toUpperCase().replaceAll(" ", "");
    const parsed = input?.match(/^(RN|R|G|L)-?([0-9]+)$/);
    if (input && !parsed) fail("INVALID_INPUT", "Use a single number such as RN-52, R217, G12, or L10.");
    const prefix = parsed?.[1] ?? a.number_prefix ?? "RN";
    if (!parsed && a.number_from===undefined && a.number_to===undefined && !a.number_prefix) return null;
    const lo=parsed ? Number(parsed[2]) : a.number_from ?? 1;
    const hi=parsed ? lo : a.number_to ?? Number.MAX_SAFE_INTEGER;
    if (!Number.isSafeInteger(lo) || lo>hi) fail("INVALID_INPUT","Invalid research number range.");
    if (prefix==="RN") return { prefix,lo,hi };
    const ids=[];
    let cursor="";
    for (;;) {
      const rows=await this.rows("SELECT id,title FROM pages WHERE project=? AND id>? ORDER BY id LIMIT 1200",this.project,cursor);
      for (const row of rows) {
        if (legacyNumbers(row.title).some(n=>{
          if (!n.startsWith(prefix)) return false;
          const [start,end]=n.split("–").map(x=>Number(x.slice(1)));
          return start<=hi && (end??start)>=lo;
        })) ids.push(row.id);
      }
      if (rows.length<1200) break;
      cursor=rows.at(-1).id;
    }
    return { prefix,lo,hi,ids };
  }
  async search(a) {
    const limit=a.limit??15, offset=a.offset??0, scope=a.scope??"pages";
    const filters=[];
    const where=[];
    const date=a.sort==="oldest" ? "ASC" : "DESC";
    const order=["revision_asc","revision_desc"].includes(a.sort)
      ? "revision "+(a.sort==="revision_asc"?"ASC":"DESC")+",id" : "updated_at "+date+",id";
    const number=await this.legacyNumberFilter(a);
    if (number?.ids) { where.push("coalesce(page,id) IN (SELECT value FROM json_each(?))"); filters.push(JSON.stringify(number.ids)); }
    else if (number) { where.push("number BETWEEN ? AND ?"); filters.push(number.lo,number.hi); }
    if (a.artifact_number !== undefined) {
      const match = /^(?:ART-)?([0-9]+)$/i.exec(a.artifact_number);
      if (!match || !Number.isSafeInteger(Number(match[1])) || Number(match[1]) < 1) fail("INVALID_INPUT", "Use an ART number such as ART-000001.");
      where.push("artifact_no=?"); filters.push(Number(match[1]));
    }
    for (const [field,v,op] of [
      ["actor",a.author,"="],["page_kind",a.kind,"="],["status",a.status,"="],
      ["updated_at",dateFilter(a.since),">="],["updated_at",dateFilter(a.until),"<="],
      ["revision",a.from_revision,">="],["revision",a.to_revision,"<="],
    ]) if (v!==undefined) { where.push(field+op+"?"); filters.push(v); }
    const term = searchExpression(a.query??"");
    if (term.sql) { where.push(term.sql); filters.push(...term.args); }
    const selects=[],params=[];
    if (scope!=="messages") {
      selects.push(`SELECT 'page' AS type,p.id,NULL AS page,sa.short_id,p.kind,p.kind AS page_kind,p.title,p.status,p.version,p.created_at,p.updated_at,
        initial.actor,latest.revision,n.number,ar.number AS artifact_no,NULL AS target,NULL AS reply_to,substr(p.body,1,1000) AS excerpt,
        p.title||char(10)||p.body||char(10)||p.details||char(10)||p.id||char(10)||coalesce(sa.short_id,'')||
        char(10)||coalesce('RN-'||n.number,'')||char(10)||coalesce('ART-'||printf('%06d',ar.number),'') AS searchable
        FROM pages p LEFT JOIN short_ids sa ON sa.project=p.project AND sa.kind='page' AND sa.entity=p.id
        LEFT JOIN events initial ON initial.project=p.project AND initial.entity=p.id AND initial.page_version=1
        LEFT JOIN events latest ON latest.project=p.project AND latest.entity=p.id AND latest.page_version=p.version
        LEFT JOIN research_numbers n ON n.project=p.project AND n.page=p.id
        LEFT JOIN artifacts ar ON ar.project=p.project AND ar.page=p.id WHERE p.project=?`);
      params.push(this.project);
    }
    if (scope!=="pages") {
      selects.push(`SELECT 'message' AS type,m.id,m.page,sa.short_id,m.kind,p.kind AS page_kind,NULL AS title,
        p.status,p.version,m.created_at,m.created_at AS updated_at,
        m.actor,m.revision,n.number,ar.number AS artifact_no,m.target,m.reply_to,substr(m.body,1,1000) AS excerpt,
        m.body||char(10)||coalesce(p.title,'')||char(10)||coalesce(sa.short_id,'')||char(10)||m.id||
        char(10)||coalesce('ART-'||printf('%06d',ar.number),'') AS searchable
        FROM messages m LEFT JOIN pages p ON p.project=m.project AND p.id=m.page
        LEFT JOIN short_ids sa ON sa.project=p.project AND sa.kind='page' AND sa.entity=p.id
        LEFT JOIN research_numbers n ON n.project=p.project AND n.page=p.id
        LEFT JOIN artifacts ar ON ar.project=m.project AND ar.page=p.id
        WHERE m.project=? AND (m.target IS NULL OR m.actor=? OR m.target=?)`);
      params.push(this.project,this.actor,this.actor);
    }
    const full=a.detail!=="brief", budget=resultBudget(a);
    const readLimit=full?Math.min(limit,16):limit;
    const rows=await this.rows(`WITH matches AS (${selects.join(" UNION ALL ")})
      SELECT type,id,page,short_id,kind,title,status,version,created_at,updated_at,actor,revision,number,artifact_no,target,reply_to,excerpt,
        count(*) OVER() AS total
      FROM matches ${where.length?"WHERE "+where.join(" AND "):""} ORDER BY ${order} LIMIT ? OFFSET ?`,
    ...params,...filters,readLimit+1,offset);
    const selected=rows.slice(0,readLimit);
    const [pages, messages]=full?await Promise.all([
      this.loadPages(selected.filter(x=>x.type==="page").map(x=>({id:x.id})),{missing:true}),
      this.visibleMessages(selected.filter(x=>x.type==="message").map(x=>x.id)),
    ]):[[],[]];
    const pageMap=new Map(pages.map(p=>[p.id,p])), messageMap=new Map(messages.map(m=>[m.id,m]));
    const items=rows.map(({total,number,artifact_no,...x})=>({
      ...x, ...pageMap.get(x.id), ...(messageMap.has(x.id)&&messageMap.get(x.id)),
      research_number:numberLabel(number), artifact_number:artifactLabel(artifact_no),
      ...(x.title&&{legacy_research_numbers:legacyNumbers(x.title)}),
    }));
    const out=resultPage(items,readLimit,offset,Math.floor(budget*(full?0.75:0.98)),(item,b)=>compactPage(item,b));
    out.total_matches=rows[0]?.total??0;
    out.omitted_after=Math.max(0,out.total_matches-offset-out.items.length);
    if (number?.ids && a.research_number) out.legacy_number={ value:a.research_number, matching_pages:number.ids.length, ambiguous:number.ids.length>1 };
    if (full) out.related=this.boundedContext(await this.pageContext(out.items.map(x=>x.page??x.id).filter((id,i)=>out.items[i].type==="page"||out.items[i].page),a),Math.floor(budget*0.25));
    return out;
  }
  async visibleMessages(ids) {
    if (!ids.length) return [];
    return this.rows(`SELECT m.id,m.revision,m.page,m.actor,m.target,m.reply_to,m.kind,m.body,m.created_at,
        m.origin,m.original_text,m.summary,r.retrieved_at AS recipient_retrieved_at,r.acknowledged_at AS recipient_acknowledged_at
      FROM messages m LEFT JOIN message_receipts r ON r.project=m.project AND r.message_id=m.id AND r.actor=?
      WHERE m.project=? AND m.id IN (SELECT value FROM json_each(?)) AND (m.target IS NULL OR m.actor=? OR m.target=?)`,
    this.actor,this.project,JSON.stringify(ids),this.actor,this.actor);
  }
  async history(a) {
    const limit=a.limit??15, budget=resultBudget(a);
    const where=[],vals=[];
    const order=["oldest","revision_asc"].includes(a.sort)?"ASC":"DESC";
    for (const [field,v,op] of [
      ["page",a.page_id,"="],["actor",a.author,"="],["kind",a.kind,"="],["revision",a.before,"<"],["revision",a.after,">"],
      ["created_at",dateFilter(a.since),">="],["created_at",dateFilter(a.until),"<="],
      ["revision",a.from_revision,">="],["revision",a.to_revision,"<="],
    ]) if(v!==undefined){where.push(field+op+"?");vals.push(v);}
    const byThread=a.thread_id ? `,
      ancestors(id,reply_to) AS (SELECT id,reply_to FROM allowed WHERE id=?
        UNION SELECT m.id,m.reply_to FROM allowed m JOIN ancestors a ON a.reply_to=m.id),
      thread(id) AS (SELECT id FROM ancestors WHERE reply_to IS NULL OR NOT EXISTS (SELECT 1 FROM allowed p WHERE p.id=ancestors.reply_to)
        UNION SELECT m.id FROM allowed m JOIN thread t ON t.id=m.reply_to)`:"";
    if(a.thread_id){where.push("id IN (SELECT id FROM thread)");vals.unshift(a.thread_id);}
    const rows=await this.rows(`WITH RECURSIVE allowed AS (SELECT project,id,revision,page,actor,target,reply_to,kind,body,created_at,origin,original_text,summary
      FROM messages WHERE project=? AND ${visible}) ${byThread}
      SELECT m.*, (SELECT json_extract(e.payload,'$.message.request_status') FROM events e WHERE e.project=? AND e.revision=m.revision) AS request_status,
        (SELECT r.retrieved_at FROM message_receipts r WHERE r.project=m.project AND r.message_id=m.id
          AND r.actor=CASE WHEN m.actor=? THEN m.target ELSE ? END) AS target_retrieved_at,
        (SELECT r.acknowledged_at FROM message_receipts r WHERE r.project=m.project AND r.message_id=m.id
          AND r.actor=CASE WHEN m.actor=? THEN m.target ELSE ? END) AS target_acknowledged_at,
        (SELECT count(*) FROM message_receipts r WHERE r.project=m.project AND r.message_id=m.id) AS retrieved_by_count,
        (SELECT count(*) FROM message_receipts r WHERE r.project=m.project AND r.message_id=m.id AND r.acknowledged_at IS NOT NULL) AS acknowledged_by_count,
        ${a.thread_id?"(SELECT count(*) FROM allowed c WHERE c.reply_to=m.id)":"NULL"} AS reply_count
      FROM allowed m ${where.length?"WHERE "+where.join(" AND "):""} ORDER BY revision ${order} LIMIT ?`,
    this.project,this.actor,this.actor,...(a.thread_id?[vals.shift()]:[]),this.project,this.actor,this.actor,this.actor,this.actor,...vals,limit+1);
    const data=resultPage(a.detail==="brief"?rows.map(m=>({...m,body:clip(m.body,700)})):rows,limit,0,budget,
      (m,b)=>({...m,body:clip(m.body,Math.max(200,b-700)),content_truncated:true}));
    return {items:data.items,omitted_in_batch:data.omitted_in_batch,
      next_before:order==="DESC"&&data.next_offset!==null?data.items.at(-1).revision:null,
      next_after:order==="ASC"&&data.next_offset!==null?data.items.at(-1).revision:null};
  }
  async sync(a) {
    const session = await this.session();
    const head = await this.head();
    const after = a.after ?? (a.export_all ? 0 : session.fetched);
    const through = a.through ?? head.revision;
    if (after > through || through > head.revision) fail("INVALID_CURSOR", "Require after <= through <= current revision.");
    const limit = a.limit ?? 12;
    const fullPayload = a.export_all || a.include_payload;
    const rows = await this.rows(`SELECT ${eventCols},${fullPayload ? "payload" : eventSummary} FROM events
      WHERE project=? AND revision>? AND revision<=? AND (? OR ${visible})
      ORDER BY revision LIMIT ?`,
    this.project, after, through, Number(a.export_all ?? false), this.actor, this.actor, limit + 1);
    let responseBytes = 0;
    const encoder = new TextEncoder();
    const items = [];
    for (const row of rows.slice(0, limit)) {
      responseBytes += encoder.encode(row.payload).length;
      if (items.length && responseBytes > (a.budget_bytes ?? 180000)) break;
      items.push({ ...eventRow(row), own: row.actor === this.actor });
    }
    const hasMore = rows.length > items.length;
    const nextAfter = hasMore ? items.at(-1).revision : through;
    for (const item of items) {
      if (item.kind === "message.sent" && item.payload?.message && !item.payload.message.origin) {
        item.payload.message.origin = "legacy_unknown";
      } else if (item.kind === "message.sent" && item.payload?.id && !item.payload.origin) {
        item.payload.origin = "legacy_unknown";
      }
    }
    const retrievedMessages = items.filter(item => item.kind === "message.sent" && item.actor !== this.actor &&
      (item.target == null || item.target === this.actor) && (item.payload?.message?.id || item.payload?.id))
      .map(item => item.payload.message?.id ?? item.payload.id);
    const syncStatements = [];
    const retrievedAt = now();
    if (!a.export_all && after <= session.fetched && nextAfter > session.fetched) {
      syncStatements.push(this.sql("UPDATE sessions SET fetched=max(fetched,?),seen_at=? WHERE project=? AND id=?",
        nextAfter, retrievedAt, this.project, this.actor));
    }
    if (retrievedMessages.length) syncStatements.push(this.sql(`INSERT OR IGNORE INTO message_receipts(project,message_id,actor,retrieved_at)
      SELECT ?,value,?,? FROM json_each(?)`, this.project, this.actor, retrievedAt, JSON.stringify(retrievedMessages)));
    if (syncStatements.length) await this.batch(syncStatements);
    if (retrievedMessages.length) {
      const receipts = await this.rows(`SELECT message_id,retrieved_at,acknowledged_at FROM message_receipts
        WHERE project=? AND actor=? AND message_id IN (SELECT value FROM json_each(?))`,
      this.project, this.actor, JSON.stringify(retrievedMessages));
      const receiptMap = new Map(receipts.map(row => [row.message_id,row]));
      for (const item of items) {
        const messageId = item.payload?.message?.id ?? item.payload?.id;
        const receipt = messageId ? receiptMap.get(messageId) : null;
        if (receipt) item.message_receipt = { state: receipt.acknowledged_at ? "acknowledged" : "retrieved",
          retrieved_at: receipt.retrieved_at, acknowledged_at: receipt.acknowledged_at };
      }
    }
    const result = { items, next_after: nextAfter, through, has_more: hasMore };
    if (!a.export_all && a.mode==="research") {
      const compressible=new Map();
      for(const item of items) {
        const counterexample=item.payload.page?.kind==="counterexample"||item.payload.page?.status==="refuted"||
          item.payload.kind==="counterexample"||item.payload.status==="refuted";
        if(item.kind==="page.updated"&&!item.important&&!counterexample) {
          const group=compressible.get(item.entity)??[];
          group.push(item.revision);
          compressible.set(item.entity,group);
        }
      }
      const dropped=new Set();
      for(const group of compressible.values()) for(const rev of group.slice(0,-1)) dropped.add(rev);
      result.items=items.filter(x=>!dropped.has(x.revision));
      result.collapsed_revisions=[...dropped].sort((x,y)=>x-y);
      if(dropped.size)result.exact_range={after,through:nextAfter};
    }
    if (!a.export_all) {
      const pageEvents = items.filter(event => event.page_version !== null);
      const aliases = await this.pageAliases(pageEvents.map(event => event.entity));
      for (const event of pageEvents) event.short_id = aliases.get(event.entity);
    }
    if (a.export_all) return result;
    const notices = await this.rows(`
      SELECT e.revision,e.actor,e.kind,e.entity,e.target,e.created_at,
        CASE e.kind WHEN 'message.sent' THEN substr(json_extract(e.payload,'$.message.body'),1,500)
          ELSE json_extract(e.payload,'$.correction.reason') END AS excerpt
      FROM events e WHERE e.project=? AND e.important=1 AND e.revision>? AND e.actor<>?
        AND (e.target IS NULL OR e.target=?)
        AND NOT EXISTS (SELECT 1 FROM receipts r WHERE r.project=e.project AND r.revision=e.revision AND r.actor=?)
      ORDER BY e.revision LIMIT 26`,
    this.project, a.notices_after ?? 0, this.actor, this.actor, this.actor);
    result.pending_notices = notices.slice(0, 25);
    result.notices_next_after = notices.length > 25 ? notices[24].revision : null;
    return result;
  }
  async inbox(a, targets, checkpoint) {
    const limit=a.notice_limit??8;
    const view=receiptView(a);
    const rows=await this.rows(`
      WITH own(page) AS (
        SELECT entity FROM events WHERE project=?1 AND actor=?2 AND page_version IS NOT NULL
        UNION SELECT page FROM claims WHERE project=?1 AND actor=?2
        UNION SELECT page FROM research_focus WHERE project=?1 AND actor=?2 AND page IS NOT NULL
        UNION SELECT j.value FROM research_focus f,json_each(f.related) j WHERE f.project=?1 AND f.actor=?2
      ), current_targets(page) AS (
        SELECT value FROM json_each(?3)
        UNION SELECT target FROM links WHERE project=?1 AND source=?4
        UNION SELECT source FROM links WHERE project=?1 AND target=?4
      ), watched(page) AS MATERIALIZED (
        SELECT page FROM own UNION SELECT page FROM current_targets
      ), citing(page) AS MATERIALIZED (
        SELECT DISTINCT l.source FROM links l WHERE l.project=?1 AND l.target IN (SELECT page FROM watched)
          AND l.relation IN ('depends_on','proves','refutes','verifies','corrects','resolved_by','related')
      ), relevant AS MATERIALIZED (
        SELECT e.revision,e.actor,e.entity,e.kind AS change_kind,e.page_version,e.created_at,
          m.id AS message_id,m.kind AS message_kind,m.reply_to,m.target,m.origin,m.original_text,m.summary,
          coalesce(m.page, CASE WHEN e.page_version IS NOT NULL OR e.kind='link.added' THEN e.entity END) AS page,
          p.title,
          coalesce(parent.actor,'') AS parent_actor,
          nr.delivered_at,coalesce(nr.acknowledged_at,legacy.acknowledged_at) AS acknowledged_at,
          mr.retrieved_at AS message_retrieved_at,mr.acknowledged_at AS message_acknowledged_at,
          (e.important=1 OR m.target=?2 OR m.kind IN ('objection','correction','request')
            OR p.kind='counterexample'
            OR p.status='refuted'
            OR EXISTS (SELECT 1 FROM links l WHERE l.project=?1 AND l.source=e.entity AND l.relation='refutes')) AS important,
          CASE WHEN parent.actor=?2 THEN CASE WHEN parent.kind='request' THEN 'request_response' ELSE 'message_reply' END
            WHEN m.target=?2 THEN 'direct'
            WHEN m.kind='request' AND m.target IS NULL THEN 'team_request'
            WHEN m.kind='announcement' AND e.important=1 THEN 'announcement'
            WHEN m.page IN (SELECT page FROM own) THEN 'page_discussion'
            WHEN m.page IN (SELECT page FROM current_targets) THEN 'related_discussion'
            WHEN e.kind='page.corrected' AND EXISTS (SELECT 1 FROM links l WHERE l.project=?1 AND l.target=e.entity
              AND l.relation='depends_on'
              AND (l.target_version=0 OR l.target_version=json_extract(e.payload,'$.correction.version'))
              AND l.source IN (SELECT page FROM watched)) THEN 'dependency_correction'
            WHEN e.page_version IS NOT NULL AND e.entity IN (SELECT page FROM watched)
              THEN CASE WHEN p.status='resolved' THEN 'resolution' ELSE 'page_update' END
            WHEN e.kind='link.added' AND e.entity IN (SELECT page FROM watched)
              AND json_extract(e.payload,'$.relation') IN ('resolved_by','proves','refutes','verifies','corrects') THEN 'related_result'
            WHEN (e.page_version IS NOT NULL OR e.kind='link.added') AND e.entity IN (SELECT page FROM citing) THEN 'related_result'
          END AS reason
        FROM events e
        LEFT JOIN messages m ON e.kind='message.sent' AND m.project=e.project AND m.revision=e.revision
        LEFT JOIN messages parent ON parent.project=m.project AND parent.id=m.reply_to
        LEFT JOIN pages p ON p.project=e.project AND p.id=coalesce(m.page, e.entity)
        LEFT JOIN message_receipts mr ON mr.project=e.project AND mr.actor=?2 AND mr.message_id=m.id
        LEFT JOIN notice_receipts nr ON nr.project=e.project AND nr.actor=?2 AND nr.view_id=?5 AND nr.revision=e.revision
        LEFT JOIN receipts legacy ON ?5='' AND legacy.project=e.project AND legacy.actor=?2 AND legacy.revision=e.revision
        WHERE e.project=?1 AND e.revision<?6 AND e.actor<>?2 AND (e.target IS NULL OR e.target=?2)
          AND (e.page_version IS NOT NULL OR e.kind IN ('message.sent','link.added'))
      ), ranked AS (
        SELECT *, CASE WHEN important THEN 1 ELSE 0 END AS priority,
          row_number() OVER (PARTITION BY CASE WHEN important THEN 1 ELSE 0 END ORDER BY revision DESC) AS rn,
          count(*) OVER (PARTITION BY CASE WHEN important THEN 1 ELSE 0 END) AS total
        FROM relevant WHERE reason IS NOT NULL AND (?7=1 OR acknowledged_at IS NULL)
      )
      SELECT r.revision,r.actor,r.entity,r.change_kind,r.page_version,r.created_at,r.message_id,r.message_kind,
        r.reply_to,r.page,r.origin,r.original_text,r.summary,r.priority,r.reason,r.title,r.delivered_at,r.acknowledged_at,
        r.message_retrieved_at,r.message_acknowledged_at,r.rn,r.total,
        ps.short_id AS page_short_id,sa.short_id AS actor_short_id,json_extract(e.payload,'$.message.request_status') AS request_status,
        substr(coalesce(m.body,json_extract(e.payload,'$.correction.reason'),json_extract(e.payload,'$.page.details.statement'),
          json_extract(e.payload,'$.page.body'),json_extract(e.payload,'$.relation')),1,12000) AS body
      FROM ranked r JOIN events e ON e.project=?1 AND e.revision=r.revision
      LEFT JOIN messages m ON m.project=?1 AND m.id=r.message_id
      LEFT JOIN short_ids ps ON ps.project=?1 AND ps.kind='page' AND ps.entity=r.page
      LEFT JOIN short_ids sa ON sa.project=?1 AND sa.kind='session' AND sa.entity=r.actor
      WHERE r.rn<=?8 ORDER BY r.priority DESC,r.revision DESC`,
    this.project,this.actor,JSON.stringify(targets),checkpoint??null,view,a.notice_before??Number.MAX_SAFE_INTEGER,
    Number(a.include_acknowledged??false),limit);
    const output={ important:[], regular:[], omitted:{important:0,regular:0}, next_before:{important:null,regular:null} };
    for(const [priority,key] of [[1,"important"],[0,"regular"]]){
      const group=rows.filter(r=>r.priority===priority);
      let remaining=Math.min(priority?14500:10000,Math.floor(resultBudget(a)*(priority?0.34:0.26)));
      for(const r of group){
        const {total,rn,priority,body,...base}=r;
        const state=r.acknowledged_at?"acknowledged":r.delivered_at?"included":"new";
        const want=r.priority ? 4400 : state!=="new" ? 320 : r.message_id ? 3200 : 850;
        const message_state=r.message_id ? (r.message_acknowledged_at?"acknowledged":r.message_retrieved_at?"retrieved":"sent") : null;
        const item={...base, state, ...(r.message_id&&{message_state}), body:clip(body,Math.min(want,Math.max(180,remaining-700)))};
        if(item.body!==body)item.body_excerpt=true;
        const size=bytes(item);
        if(size>remaining&&output[key].length)break;
        output[key].push(item);
        remaining-=size;
      }
      output.omitted[key]=Math.max(0,(group[0]?.total??0)-output[key].length);
      if(output.omitted[key]&&output[key].length)output.next_before[key]=output[key].at(-1).revision;
    }
    const delivered=[...output.important,...output.regular].filter(r=>r.state==="new").map(r=>r.revision);
    if(delivered.length) await this.run(`INSERT OR IGNORE INTO notice_receipts(project,actor,view_id,revision,delivered_at)
      SELECT ?,?,?,value,? FROM json_each(?)`,this.project,this.actor,view,now(),JSON.stringify(delivered));
    const deliveredMessages=[...output.important,...output.regular].filter(r=>r.message_id).map(r=>r.message_id);
    if(deliveredMessages.length) await this.run(`INSERT OR IGNORE INTO message_receipts(project,message_id,actor,retrieved_at)
      SELECT ?,value,?,? FROM json_each(?)`,this.project,this.actor,now(),JSON.stringify(deliveredMessages));
    return output;
  }
  async ack(a) {
    const view=receiptView(a);
    const ids=unique(a.revisions);
    const list=JSON.stringify(ids);
    const rows=await this.rows(`
      SELECT e.revision FROM events e JOIN sessions s ON s.project=e.project AND s.id=?2
      WHERE e.project=?1 AND e.revision IN (SELECT value FROM json_each(?3)) AND e.actor<>?2
        AND (e.target IS NULL OR e.target=?2)
        AND (EXISTS (SELECT 1 FROM notice_receipts n WHERE n.project=e.project AND n.actor=?2 AND n.view_id=?4 AND n.revision=e.revision)
          OR (?4='' AND e.important=1 AND (e.revision<=s.fetched OR EXISTS (SELECT 1 FROM resume_seen d
            WHERE d.project=e.project AND d.actor=?2 AND d.revision=e.revision))))`,this.project,this.actor,list,view);
    if(rows.length!==ids.length)fail("ACK_UNAVAILABLE","Acknowledge only information included for this view, or a fetched legacy notice.");
    const date=now();
    const statements=[this.sql(`INSERT INTO notice_receipts(project,actor,view_id,revision,delivered_at,acknowledged_at)
      SELECT ?,?,?,value,?,? FROM json_each(?) WHERE 1
      ON CONFLICT(project,actor,view_id,revision) DO UPDATE SET acknowledged_at=coalesce(notice_receipts.acknowledged_at,excluded.acknowledged_at)`,
    this.project,this.actor,view,date,date,list),
      this.sql(`INSERT INTO message_receipts(project,message_id,actor,retrieved_at,acknowledged_at)
        SELECT ?,m.id,?,?,? FROM messages m WHERE m.project=? AND m.revision IN (SELECT value FROM json_each(?))
        ON CONFLICT(project,message_id,actor) DO UPDATE SET acknowledged_at=coalesce(message_receipts.acknowledged_at,excluded.acknowledged_at)`,
      this.project,this.actor,date,date,this.project,list)];
    if(!view)statements.push(this.sql(`INSERT OR IGNORE INTO receipts(project,actor,revision,acknowledged_at)
      SELECT ?,?,value,? FROM json_each(?)`,this.project,this.actor,date,list));
    await this.batch(statements);
    return {acknowledged:ids};
  }
  async stats(a) {
    const retentionDays=30;
    const retained=Date.now()-retentionDays*86400000;
    const where=["project=?","started_ms>=?"], values=[this.project,Math.max(retained,a.after_ms??0)];
    if(a.api){where.push("api=?");values.push(a.api);}
    if(a.for_session){
      const actor=await this.resolve("session",a.for_session);
      if(!await this.session(actor))fail("SESSION_REQUIRED","Unknown research session.");
      where.push("session_key=?");values.push(await sessionLogKey(this.project,actor));
    }
    if(a.before_ms!==undefined){
      if(a.before_trace){where.push("(started_ms<? OR (started_ms=? AND trace_id<?))");values.push(a.before_ms,a.before_ms,a.before_trace);}
      else{where.push("started_ms<?");values.push(a.before_ms);}
    }else if(a.before_trace)fail("INVALID_INPUT","before_trace requires before_ms.");
    const predicate=where.join(" AND ");
    if(a.aggregate){
      const items=await this.rows(`
        WITH ranked AS (
          SELECT api,duration_ms,db_ms,error_code,row_number() OVER(PARTITION BY api ORDER BY duration_ms) AS rn,
            count(*) OVER(PARTITION BY api) AS n FROM research_operations WHERE ${predicate}
        )
        SELECT api,count(*) AS calls,sum(error_code IS NOT NULL) AS errors,avg(duration_ms) AS mean,
          avg(CASE WHEN rn IN ((n+1)/2,(n+2)/2) THEN duration_ms END) AS median,
          max(CASE WHEN rn=(90*n+99)/100 THEN duration_ms END) AS p90,
          max(CASE WHEN rn=(95*n+99)/100 THEN duration_ms END) AS p95,
          max(CASE WHEN rn=(99*n+99)/100 THEN duration_ms END) AS p99,
          max(duration_ms) AS max,sum(duration_ms) AS total_ms,avg(db_ms) AS mean_db_ms
        FROM ranked GROUP BY api ORDER BY calls DESC,api`,...values);
      return {items,retention_days:retentionDays,session_key:await sessionLogKey(this.project,this.actor)};
    }
    const limit=a.limit??30;
    const rows=await this.rows(`SELECT * FROM research_operations WHERE ${predicate}
      ORDER BY started_ms DESC,trace_id DESC LIMIT ?`,...values,limit+1);
    const items=rows.slice(0,limit).map(({project,stages,page_refs,replayed,...x})=>({
      ...x, stages:JSON.parse(stages),page_refs:JSON.parse(page_refs),replayed:Boolean(replayed),
    }));
    const last=items.at(-1);
    return {items,retention_days:retentionDays,session_key:await sessionLogKey(this.project,this.actor),
      next:rows.length>limit?{before_ms:last.started_ms,before_trace:last.trace_id}:null};
  }
  async existing(requestId, fingerprint) {
    const row = await this.first("SELECT revision,payload,fingerprint,entity,kind FROM events WHERE project=? AND actor=? AND request_id=?",
      this.project, this.actor, requestId);
    if (!row) return null;
    if (row.fingerprint !== fingerprint) fail("REQUEST_ID_REUSED", "This request_id already belongs to another operation.");
    const result = { ...JSON.parse(row.payload), revision: row.revision, replayed: true };
    if (["page.created", "artifact.registered"].includes(row.kind)) {
      const artifact = await this.artifactInfo(row.entity);
      if (artifact) {
        result.artifact = artifact;
        if (result.page) { result.page.artifact_number = artifact.id; result.page.artifact_type = artifact.artifact_type; }
      }
    }
    return result;
  }
  async mutate(name, a) {
    const fingerprint = await hash([name, { ...a, session_id: this.actor }]);
    for (let attempt = 0; attempt < 16; attempt++) {
      this.writeAttempt = attempt + 1;
      this.phase = "write.replay_check";
      const prior = await this.existing(a.request_id, fingerprint);
      if (prior) return prior;
      this.phase = "write.read_revision";
      const head = await this.head();
      const revision = head.revision + 1;
      const created = now();
      let change;
      try {
        this.phase = "write.prepare";
        change = await this[name](a, revision, created);
      } catch (error) {
        const phase = this.phase;
        this.phase = "write.reconcile";
        const replay = await this.existing(a.request_id, fingerprint);
        if (replay) return replay;
        this.phase = phase;
        throw error;
      }
      this.phase = "write.prepare_batch";
      const changes = [change, ...(change.followups ?? [])];
      let stateHash = head.state_hash;
      let messageHash = head.message_hash;
      const statements = [];
      for (let i = 0; i < changes.length; i++) {
        const { kind, entity, version = null, target = null, important = false, payload } = changes[i];
        const rev = revision + i;
        stateHash = await hash([stateHash, rev, this.actor, kind, entity, version, target, important, created, payload]);
        if (kind === "message.sent") messageHash = await hash([messageHash, stateHash]);
        statements.push(this.sql(`INSERT INTO events(project,revision,actor,request_id,fingerprint,kind,entity,page_version,target,important,created_at,payload)
          VALUES(?,?,?,?,?,?,?,?,?,?,?,?)`, this.project, rev, this.actor, i === 0 ? a.request_id : crypto.randomUUID(),
        fingerprint, kind, entity, version, target, Number(important), created, JSON.stringify(payload)), ...changes[i].statements);
      }
      const lastRevision = revision + changes.length - 1;
      try {
        this.phase = "write.commit";
        const batch = await this.batch([...statements, this.sql(
          "UPDATE projects SET revision=?,state_hash=?,message_hash=? WHERE id=?", lastRevision, stateHash, messageHash, this.project)]);
        if (batch.some(entry => entry.success === false)) throw new Error("D1 batch failed");
        const result = { ...change.payload, revision, replayed: false };
        if (change.artifact) {
          const artifact = await this.artifactInfo(change.entity);
          if (artifact) {
            result.artifact = artifact;
            if (result.page) { result.page.artifact_number = artifact.id; result.page.artifact_type = artifact.artifact_type; }
          }
        }
        return result;
      } catch (error) {
        this.phase = "write.reconcile";
        const replay = await this.existing(a.request_id, fingerprint);
        if (replay) return replay;
        if (change.alias && await this.first("SELECT 1 AS present FROM short_ids WHERE project=? AND kind='page' AND short_id=?",
          this.project, change.alias)) continue;
        if ((await this.head()).revision === head.revision) {
          this.phase = "write.commit";
          throw error;
        }
      }
    }
    fail("RETRY", "Concurrent writes are still in progress. Retry with the same request_id.");
  }
  validateDetails(value) {
    for (const file of value.files ?? []) {
      const isSpace = file.type === "space_page" || file.space_id !== undefined || file.page_id !== undefined || file.url !== undefined;
      if (isSpace) {
        if (file.type !== "space_page" || (!file.page_id && !file.url)) {
          fail("INVALID_INPUT", "A Space reference requires type=space_page and an actual page_id or URL.");
        }
      } else {
        if (!file.filename || !file.provider || (!file.library_file_id && !file.file_id && !file.location)) {
          fail("INVALID_INPUT", "A file reference requires filename, provider, and a real file ID or location.");
        }
        if ((file.type === "library_file" || file.library_file_id) && file.provider !== "chatgpt_library") {
          fail("INVALID_INPUT", "Library IDs require provider=chatgpt_library.");
        }
        if (file.type === "r2_file" && file.provider !== "r2") fail("INVALID_INPUT", "r2_file requires provider=r2.");
        if (file.type === "external_file" && file.provider !== "external") fail("INVALID_INPUT", "external_file requires provider=external.");
      }
    }
    const proof = value.formal_proof;
    const hasLibraryRef = ref => Boolean(ref && (ref.library_file_id || ref.file_id));
    if (["kernel_checked", "reproduced"].includes(value.verification)) {
      if (!proof?.formal_system || !proof?.verifier || !proof?.verifier_version || !proof?.command ||
          proof.verification_result !== "accepted" || proof.verification_exit_code !== 0 ||
          !hasLibraryRef(proof.proof_file) || !hasLibraryRef(proof.verification_log)) {
        fail("VERIFICATION_EVIDENCE_REQUIRED", "kernel_checked requires an accepted zero-exit verifier result, verifier/version/command, formal proof file, and Library verification-log reference.");
      }
    }
    if (value.verification === "reproduced") {
      const reproduction = proof?.reproduction;
      if (!reproduction?.environment || !reproduction?.verifier || !reproduction?.verifier_version ||
          !reproduction?.command || reproduction.result !== "accepted" || reproduction.exit_code !== 0 ||
          !hasLibraryRef(reproduction.log_file)) {
        fail("REPRODUCTION_EVIDENCE_REQUIRED", "reproduced requires a second accepted zero-exit run, environment, verifier/version/command, and Library log reference.");
      }
    }
    if (proof?.related_rn?.some(value => !/^RN-[1-9][0-9]*$/.test(value))) {
      fail("INVALID_INPUT", "formal_proof.related_rn values must be RN numbers.");
    }
    if (proof?.related_artifacts?.some(value => !/^ART-[0-9]{6,}$/.test(value))) {
      fail("INVALID_INPUT", "formal_proof.related_artifacts values must be ART numbers.");
    }
  }
  async artifactInfo(page) {
    const row = await this.first("SELECT number,artifact_type,created_at,registered_by FROM artifacts WHERE project=? AND page=?", this.project, page);
    return row ? { number: row.number, id: artifactLabel(row.number), artifact_type: row.artifact_type,
      created_at: row.created_at, registered_by: row.registered_by } : null;
  }
  create(a, revision, created) {
    const page = {
      id: crypto.randomUUID(), kind: a.kind, title: a.title, body: a.body,
      status: a.status ?? (a.kind === "hypothesis" ? "proposed" : "open"), version: 1,
      created_at: created, updated_at: created, details: a.details ?? {}, research_number: numberLabel(revision),
    };
    this.validateDetails(page.details);
    if (a.artifact_type) page.artifact_type = a.artifact_type;
    const alias = page.id.slice(0, 8);
    const statements = [
      this.sql("INSERT INTO pages(project,id,kind,title,body,status,version,created_at,updated_at,details) VALUES(?,?,?,?,?,?,?,?,?,?)",
        this.project, page.id, page.kind, page.title, page.body, page.status, page.version, created, created, JSON.stringify(page.details)),
      this.aliasStatement("page", page.id, alias),
      this.sql("INSERT INTO research_numbers(project,number,page) VALUES(?,?,?)", this.project, revision, page.id),
    ];
    if (a.artifact_type) statements.push(this.sql("INSERT INTO artifacts(project,page,artifact_type,registered_by,created_at) VALUES(?,?,?,?,?)",
      this.project, page.id, a.artifact_type, this.actor, created));
    return { kind: "page.created", entity: page.id, version: page.version, alias, artifact: Boolean(a.artifact_type),
      payload: { page }, statements };
  }
  async register_artifact(a, revision, created) {
    const page = await this.page(a.page_id);
    const existing = await this.artifactInfo(page.id);
    if (existing) fail("ARTIFACT_EXISTS", "This page is already registered as " + existing.id + ".");
    return { kind: "artifact.registered", entity: page.id, artifact: true,
      payload: { page, artifact_type: a.artifact_type },
      statements: [this.sql("INSERT INTO artifacts(project,page,artifact_type,registered_by,created_at) VALUES(?,?,?,?,?)",
        this.project, page.id, a.artifact_type, this.actor, created)] };
  }
  async publish(a, revision, created) {
    const change = this.create({ ...a, kind: a.kind ?? "method" }, revision, created);
    this.phase = "publish.references";
    const links = new Map();
    const dependencies=a.dependencies??[], references=a.references??[];
    const refs=await this.pageRefs([...dependencies,...references]);
    const pages=await this.loadPages(refs);
    this.targetPages=pages.map(page=>({page:page.id,version:page.version}));
    for(const [i,page] of pages.entries()){
      const relation=i<dependencies.length?"depends_on":"related";
      const targetVersion=refs[i].version??(relation==="depends_on"?page.version:null);
      const link={source:change.entity,target:page.id,relation,target_version:targetVersion};
      links.set(JSON.stringify(link),link);
    }
    for (const link of links.values()) {
      change.statements.push(this.sql("INSERT INTO links(project,source,target,relation,target_version) VALUES(?,?,?,?,?)",
        this.project, link.source, link.target, link.relation, link.target_version ?? 0));
    }
    if (links.size) change.payload.links = [...links.values()];
    if (a.next_step) change.payload.next_step = a.next_step;
    if (a.request) {
      this.phase = "publish.request";
      const recipient = await this.resolve("session", a.request.to_session) ?? null;
      if (recipient && (!await this.session(recipient) || recipient === this.actor)) {
        fail("INVALID_RECIPIENT", "Choose another session in the project.");
      }
      change.followups = [this.messageChange({
        page: change.entity, recipient, kind: "request", body: a.request.body, important: true,
      }, revision + 1, created)];
    }
    return change;
  }
  revise(a, revision, created) { return this.update(a, revision, created); }
  async update(a, revision, created) {
    const prior = await this.page(a.page_id);
    if (prior.version !== a.expected_version) fail("VERSION_CONFLICT", "Current version is " + prior.version + ". Read and merge before retrying.");
    if (a.correction) await this.page(a.page_id, a.correction.version);
    const page = {
      ...prior, title: a.title ?? prior.title, body: a.body ?? prior.body,
      status: a.status ?? prior.status, details: a.details ?? prior.details,
      updated_at: created, version: prior.version + 1,
    };
    this.validateDetails(page.details);
    if (!a.correction && !a.next_step && ["title", "body", "status", "details"].every(k => canonical(prior[k]) === canonical(page[k]))) {
      fail("NO_CHANGE", "Supply changed fields or a correction.");
    }
    return {
      kind: a.correction ? "page.corrected" : "page.updated", entity: page.id, version: page.version,
      important: Boolean(a.correction || (page.status === "refuted" && prior.status !== "refuted")), payload: { page, ...(a.correction && { correction: a.correction }), ...(a.next_step && { next_step: a.next_step }) },
      statements: [
        this.sql("UPDATE pages SET title=?,body=?,status=?,version=?,updated_at=?,details=? WHERE project=? AND id=?",
          page.title, page.body, page.status, page.version, created, JSON.stringify(page.details), this.project, page.id),
      ],
    };
  }
  async relate(a) {
    if (a.source === a.target) fail("INVALID_INPUT", "Choose two distinct pages.");
    await Promise.all([this.page(a.source), this.page(a.target, a.target_version)]);
    const values = [this.project, a.source, a.target, a.relation, a.target_version ?? 0];
    const exists = await this.first("SELECT 1 AS present FROM links WHERE project=? AND source=? AND target=? AND relation=? AND target_version=?", ...values);
    if (Boolean(exists) === Boolean(!a.remove)) fail("NO_CHANGE", exists ? "Link is already present." : "Link is absent.");
    return {
      kind: a.remove ? "link.removed" : "link.added", entity: a.source,
      payload: { source: a.source, target: a.target, relation: a.relation, target_version: a.target_version ?? null },
      statements: [this.sql(a.remove
        ? "DELETE FROM links WHERE project=? AND source=? AND target=? AND relation=? AND target_version=?"
        : "INSERT INTO links(project,source,target,relation,target_version) VALUES(?,?,?,?,?)", ...values)],
    };
  }
  async send(a, revision, created) {
    let page = a.page_id ?? null;
    let recipient = a.to_session ?? null;
    if (a.reply_to) {
      const parent = await this.first(`SELECT page,actor,target,kind FROM messages WHERE project=? AND id=? AND ${visible}`,
        this.project, a.reply_to, this.actor, this.actor);
      if (!parent) fail("MESSAGE_NOT_FOUND", "Parent message was not found.");
      if(a.request_status&&parent.kind!=="request")fail("INVALID_INPUT","request_status requires a reply to a request.");
      const inherited = parent.target ? (parent.actor === this.actor ? parent.target : parent.actor) : null;
      if ((page !== null && page !== parent.page) || (recipient !== null && recipient !== inherited)) {
        fail("INVALID_INPUT", "A reply must keep the parent message's scope.");
      }
      page = parent.page;
      recipient = inherited;
    }
    if(a.request_status&&!a.reply_to)fail("INVALID_INPUT","request_status requires reply_to.");
    if (page) await this.page(page);
    if (recipient && (!await this.session(recipient) || recipient === this.actor)) {
      fail("INVALID_RECIPIENT", "Choose another session in the project.");
    }
    return this.messageChange({ page, recipient, replyTo: a.reply_to, kind: a.kind ?? (a.reply_to ? "reply" : "discussion"),
      body: a.body, important: a.important, requestStatus:a.request_status, origin:a.origin,
      originalText:a.original_text, summary:a.summary }, revision, created);
  }
  messageChange({ page, recipient, replyTo, kind, body, important, requestStatus, origin, originalText, summary }, revision, created) {
    const message = { id: crypto.randomUUID(), revision, page, actor: this.actor, target: recipient,
      reply_to: replyTo ?? null, kind, body, created_at: created, origin:origin ?? "agent_report",
      original_text:originalText ?? null, summary:summary ?? null,
      delivery: { status:"sent", retrieved_at:null, acknowledged_at:null },
      ...(requestStatus&&{request_status:requestStatus}) };
    important = Boolean(important || ["request", "correction"].includes(kind));
    return { kind: "message.sent", entity: message.id, target: recipient, important, payload: { message }, statements: [
      this.sql("INSERT INTO messages(project,id,revision,page,actor,target,reply_to,kind,body,created_at,origin,original_text,summary) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)",
        this.project, message.id, revision, page, this.actor, recipient, message.reply_to, message.kind, message.body, created,
        message.origin, message.original_text, message.summary),
    ] };
  }
  async assign(a, revision, created) {
    if (["focus", "clear_focus"].includes(a.action)) {
      if (a.action === "clear_focus") return { kind: "focus.cleared", entity: this.actor, payload: { session_id: this.actor }, statements: [
        this.sql("DELETE FROM research_focus WHERE project=? AND actor=?", this.project, this.actor),
      ] };
      if (!a.target || !a.method) fail("INVALID_INPUT", "Focus requires target and method.");
      const related = unique(await Promise.all((a.related_pages ?? []).map(page => this.resolve("page", page))));
      if (a.page_id || related.length) await this.loadPages(unique([a.page_id, ...related]).map(id => ({ id })));
      const focus = { page: a.page_id ?? null, target: a.target, method: a.method, obstacle: a.obstacle ?? null,
        related_pages: related, revision, updated_at: created, session_id: this.actor };
      return { kind: "focus.declared", entity: this.actor, payload: { focus }, statements: [this.sql(`
        INSERT INTO research_focus(project,actor,page,target,method,obstacle,related,revision,updated_at) VALUES(?,?,?,?,?,?,?,?,?)
        ON CONFLICT(project,actor) DO UPDATE SET page=excluded.page,target=excluded.target,method=excluded.method,
          obstacle=excluded.obstacle,related=excluded.related,revision=excluded.revision,updated_at=excluded.updated_at`,
      this.project, this.actor, focus.page, focus.target, focus.method, focus.obstacle, JSON.stringify(related), revision, created)] };
    }
    if (!a.page_id) fail("INVALID_INPUT", "Claim and release require page_id.");
    await this.page(a.page_id);
    const values = [this.project, a.page_id, this.actor];
    const exists = await this.first("SELECT 1 AS present FROM claims WHERE project=? AND page=? AND actor=?", ...values);
    if (Boolean(exists) === (a.action === "claim")) fail("NO_CHANGE", exists ? "Assignment already exists." : "Assignment is absent.");
    const statement = a.action === "claim"
      ? this.sql("INSERT INTO claims(project,page,actor,started_at) VALUES(?,?,?,?)", ...values, created)
      : this.sql("DELETE FROM claims WHERE project=? AND page=? AND actor=?", ...values);
    return { kind: "assignment." + a.action, entity: a.page_id,
      payload: { page_id: a.page_id, session_id: this.actor, action: a.action }, statements: [statement] };
  }
}

const mutators = new Set(["create", "update", "relate", "send", "assign", "publish", "revise", "register_artifact"]);
function jsonRpc(id, result) { return Response.json({ jsonrpc: "2.0", id, result }); }
function rpcError(id, code, message, status = 200) {
  return Response.json({ jsonrpc: "2.0", id, error: { code, message } }, { status });
}
const sessionLogKey = (project, actor) => hash(["research-telemetry-session",project,actor]).then(value=>value.slice(0,24));
function capturedTargets(a,result){
  return unique([a.page_id,a.source,a.source?a.target:null,
    result?.page?.id,result?.message?.page,result?.focus?.page,result?.checkpoint?.page_id,
    ...(result?.related_updates??[]).map(x=>x.page_id),
    ...(result?.items??[]).map(x=>x.page??(x.type==="message"?null:x.id??(x.page_version?x.entity:null))),
  ]).filter(x=>typeof x==="string"&&/^[0-9a-f-]{36}$/.test(x)).slice(0,16);
}
async function captureOperation(env, research, spec, args, traceID, requestInfo, result, error, timing) {
  const project=research.authorized?research.project:null;
  const sessionKey=timing.sessionKey;
  const searchHash=spec?.name==="search"&&project?await hash(["research-search",project,
    Object.fromEntries(Object.entries({...args, query:args.query?.trim().toLowerCase()??""})
      .filter(([k])=>!["project","session_id","offset","limit","budget_bytes","detail","depth","related_full","related_limit"].includes(k)))]):null;
  const pageRefs=timing.targets.map(page=>({page,version:page===args.page_id?(args.version??args.expected_version??null):null}));
  for(const item of [result?.page,...(result?.items??[])].filter(x=>x?.version&&x?.id&&pageRefs.some(r=>r.page===x.id))){
    pageRefs.find(r=>r.page===item.id).version=item.version;
  }
  for(const ref of research.targetPages??[]){
    if(!pageRefs.some(x=>x.page===ref.page&&x.version===ref.version))pageRefs.push(ref);
  }
  if(result?.page_id&&result.version){
    const own=pageRefs.find(x=>x.page===timing.targets[0]);
    if(own)own.version=result.version;
  }
  const values=[traceID,project,sessionKey,spec?.name??"unknown",RELEASE,timing.started,timing.finished,timing.duration,
    Math.round(research.dbTime),research.dbCalls,JSON.stringify(Object.fromEntries(Object.entries(research.stages).map(([k,v])=>[k,Math.round(v)]))),
    requestInfo.bytes,timing.responseBytes,JSON.stringify(pageRefs),searchHash,result?.items?.length??result?.team?.items?.length??(result?.page||result?.page_id?1:null),
    error?.code??null,args.request_id&&project?await hash(["research-request",project,args.request_id]):null,requestInfo.trace,
    research.writeAttempt??null,timing.writeRevision??null,Number(Boolean(result?.replayed))];
  const append=env.DB.prepare(`INSERT INTO research_operations(trace_id,project,session_key,api,release,started_ms,finished_ms,duration_ms,
    db_ms,db_calls,stages,request_bytes,response_bytes,page_refs,search_hash,result_count,error_code,request_key,upstream_trace,write_attempt,write_revision,replayed)
    VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).bind(...values);
  if(project){
    await env.DB.batch([append,env.DB.prepare("UPDATE sessions SET seen_at=max(seen_at,?) WHERE project=? AND id=?")
      .bind(new Date(timing.finished).toISOString(),project,research.actor)]);
  }else await append.run();
  if(spec?.name==="stats" || Math.random()<0.03){
    await env.DB.prepare(`DELETE FROM research_operations WHERE trace_id IN
      (SELECT trace_id FROM research_operations WHERE started_ms<? ORDER BY started_ms LIMIT 500)`)
      .bind(Date.now()-30*86400000).run();
  }
}
async function toolCall(env, owner, params, ctx, requestInfo) {
  const started = performance.now();
  const startedMs=Date.now();
  const traceID = crypto.randomUUID();
  const spec = toolSpecs.find(t => t.name === params?.name);
  const input = params?.arguments ?? {};
  const args = {...input};
  const meta=Object.fromEntries(Object.keys(common).filter(k=>Object.hasOwn(args,k)).map(k=>[k,args[k]]));
  for(const k of Object.keys(meta))delete args[k];
  const research = new Research(env.DB, owner, args?.project, args?.session_id);
  let result,error,state,stateException,failure,writeRevision,context,contextError;
  let targets=[];
  try {
    research.phase = "validate_input";
    if (!spec) fail("UNKNOWN_TOOL", "Unknown tool.");
    validate(spec.inputSchema, input);
    await research.init();
    if (spec.name === "join" || spec.name === "resume") {
      research.phase = "execute";
      result = await research[spec.name](args, meta);
      if(meta.ack_revisions)context={acknowledgement:await research.ack({...meta,revisions:meta.ack_revisions})};
    } else {
      research.phase = "authorize";
      if (spec.name !== "projects" || args.project !== undefined || args.session_id !== undefined) await research.authorize();
      research.phase = "resolve_input";
      await research.normalize(spec.name, args);
      if(meta.ack_revisions){
        research.phase="acknowledge";
        context={acknowledgement:await research.ack({...meta,revisions:meta.ack_revisions})};
      }
      if (mutators.has(spec.name)) {
        research.phase = "write.fingerprint";
        if (!args.request_id) args.request_id = await hash([spec.name, research.actor, { ...args, session_id: research.actor }]);
        result = await research.mutate(spec.name, args);
        writeRevision = result.revision;
      } else {
        research.phase = "execute";
        result = await research[spec.name](spec.name==="ack"?{...args,...meta}:args);
      }
    }
    targets=unique([...capturedTargets(args,result),...(research.targetPages??[]).map(x=>x.page)]).slice(0,16);
    if (result?.page && ["create", "update", "publish", "revise", "register_artifact"].includes(spec.name)) {
      research.phase = "format.short_id";
      const shortID = await research.shortID("page", result.page.id);
      if (spec.name === "publish" || spec.name === "revise" || spec.name === "register_artifact") {
        result = { page_id: shortID, version: result.page.version, revision: result.revision,
          research_number: result.page.research_number??null, artifact_number: result.artifact?.id ?? result.page.artifact_number ?? null,
          artifact_type: result.artifact?.artifact_type ?? result.page.artifact_type ?? null,
          replayed: result.replayed, ...(spec.name === "publish" && {
            linked: result.links?.length ?? 0, request_saved: Boolean(args.request),
          }) };
      } else {
        result.page.short_id = shortID;
      }
    }
  } catch (err) {
    failure = { failure_phase: research.phase };
    if (err instanceof Failure) {
      error = { code: err.code, message: err.message };
    } else {
      error = { code: "INTERNAL", message: "The operation could not be completed. Retry a write with identical inputs.", trace_id: traceID };
      failure.exception_type = exceptionType(err);
      failure.failure_category = failureCategory(err);
    }
  }
  if(!error&&research.authorized&&!args.export_all&&spec.name!=="stats"){
    research.phase="context.inbox";
    try {
      const inbox=await research.inbox({...args,...meta},targets,result?.checkpoint?.page_id);
      context={inbox,...context};
      if(targets.length&&!result?.related&&["publish","create","revise","update","send","relate","assign","history","sync"].includes(spec.name)){
        research.phase="context.related";
        context.related=research.boundedContext(await research.pageContext(targets.slice(0,6),{...args,related_limit:3}),8000);
      }
    }catch(err){
      contextError={context_phase:research.phase,context_error_type:exceptionType(err),context_failure_category:failureCategory(err)};
      context={...context,error:{code:"CONTEXT_UNAVAILABLE",trace_id:traceID}};
    }
  }
  try {
    research.phase="state";
    state = await research.state(["publish", "resume", "revise"].includes(spec?.name));
  } catch (err) {
    stateException = { state_exception_type: exceptionType(err), state_failure_category: failureCategory(err) };
  }
  const sessionKey=research.authorized?await sessionLogKey(research.project,research.actor):null;
  const finishedMs=Date.now(), duration=Math.round(performance.now()-started);
  const log = JSON.stringify({ event: "research.mcp.call", release: RELEASE, tool: spec?.name ?? "unknown",
    ...(research.authorized&&{project:research.slug,research_session:sessionKey}),
    outcome: error ? "error" : "ok", code: error?.code ?? null, trace_id: traceID, state_error: Boolean(stateException),
    duration_ms: duration, replayed: result?.replayed ?? false,
    write_attempt: research.writeAttempt, write_revision: writeRevision, ...failure, ...stateException, ...contextError });
  if (error?.code === "INTERNAL" || stateException || contextError) console.error(log);
  else console.info(log);
  const output = { ...(context&&{context}), state: state ?? null, result: error ? null : result, ...(error && { error }) };
  const wrapped={ content: [{ type: "text", text: JSON.stringify(output) }], ...(error && { isError: true }) };
  if(ctx?.waitUntil){
    const responseBytes=bytes({jsonrpc:"2.0",id:requestInfo.id,result:wrapped});
    ctx.waitUntil(captureOperation(env,research,spec,args,traceID,requestInfo,result,error,{
      started:startedMs,finished:finishedMs,duration,responseBytes,writeRevision,sessionKey,
      targets:result?.message?.target?[]:targets,
    }).catch(err=>console.error(JSON.stringify({event:"research.telemetry.error",trace_id:traceID,error_type:exceptionType(err),category:failureCategory(err)}))));
  }
  return wrapped;
}

export default {
  async fetch(request, env, ctx) {
    const path = new URL(request.url).pathname;
    if (path === "/") return new Response("Research MCP\n", { headers: { "Content-Type": "text/plain; charset=utf-8" } });
    if (path !== "/mcp") {
      return await researchOAuth(request, env, ctx, {
        toolSpecs, toolCall, version: VERSION, release: RELEASE,
      }) ?? new Response("Not found", { status: 404 });
    }
    if (request.method !== "POST") return new Response("Use POST", { status: 405, headers: { Allow: "POST" } });
    let message, requestBytes;
    try {
      const text = await request.text();
      requestBytes=encoder.encode(text).length;
      if (text.length > 262144) return rpcError(null, -32600, "Request too large", 413);
      message = JSON.parse(text);
    } catch {
      return rpcError(null, -32700, "Parse error", 400);
    }
    const id = message?.id ?? null;
    if (!message || message.jsonrpc !== "2.0" || typeof message.method !== "string" ||
        (id !== null && !["number", "string"].includes(typeof id))) return rpcError(null, -32600, "Invalid request", 400);
    if (!Object.hasOwn(message, "id")) return new Response(null, { status: 202 });
    // Discovery exposes only the public tool contract. Sites authenticates tool execution.
    switch (message.method) {
      case "server/discover":
        return jsonRpc(id, { supportedVersions: [VERSION], capabilities: { tools: {} },
          serverInfo: { name: "research-mcp", version: RELEASE } });
      case "tools/list":
        return jsonRpc(id, { tools: toolSpecs });
      case "tools/call": {
        const owner = await nativeResearchOwner(request,env);
        if (!owner) return rpcError(id, -32001, "Authenticated ChatGPT identity required", 401);
        const trace=request.headers.get("traceparent")?.match(/^[0-9a-f]{2}-([0-9a-f]{32})-[0-9a-f]{16}-[0-9a-f]{2}$/i)?.[1]??null;
        return jsonRpc(id, await toolCall(env, owner, message.params, ctx, {id,trace,bytes:requestBytes}));
      }
      default: return rpcError(id, -32601, "Method not found");
    }
  },
};
