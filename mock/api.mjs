// In-memory stand-in for the Konzertmeister API with made-up data.
// Paths and field names follow the OpenAPI document; error responses and the page size are assumptions.
import { createServer } from "node:http";
import { pathToFileURL } from "node:url";

export const MOCK_API_KEY = "mock-api-key";
const PAGE_SIZE = 10;

function seed() {
  const day = 24 * 60 * 60 * 1000;
  const inDays = (days) => new Date(Date.now() + days * day).toISOString().replace(/\.\d+Z$/, "+00:00");
  // Like the real API, organisation objects carry data the MCP server has to strip.
  const org = { id: 100, name: "Mock Brass Band", token: "mock-org-token" };

  const members = [
    ["Anna", "Alt"],
    ["Ben", "Bass"],
    ["Clara", "Cornet"],
  ].map(([firstname, lastname], i) => ({
    kmUserId: i + 1,
    firstname,
    lastname,
    mail: `${firstname.toLowerCase()}@example.com`,
    membershipSubOrgs: [org],
    properties: [{ memberPropertyExtId: "prop-instrument", memberPropertyName: "Instrument", propertyType: "STRING", valueString: "Trumpet" }],
  }));

  const appointment = (id, name, typId, days, extra) => ({
    id,
    name,
    typId,
    start: inDays(days),
    end: inDays(days + 0.1),
    active: true,
    published: true,
    org,
    tags: [],
    privateLinkURL: `https://example.com/private/${id}`,
    ...extra,
  });

  const appointments = [
    appointment(1001, "Past rehearsal", 1, -7),
    appointment(1002, "Weekly rehearsal", 1, 3),
    appointment(1003, "Spring concert", 2, 20, { tags: [{ id: 1, tag: "concert" }] }),
    appointment(1004, "Cancelled meeting", 3, 10, { active: false, cancelDescription: "Room unavailable" }),
  ];

  const person = ({ kmUserId, firstname, lastname, mail }) => ({
    kmUserId,
    kmUserFirstName: firstname,
    kmUserLastName: lastname,
    kmUserEmail: mail,
  });
  const replies = (values) => members.map((m, i) => ({ ...person(m), reply: values[i] }));

  return {
    members,
    appointments,
    replies: {
      1001: replies(["POSITIVE", "POSITIVE", "NEGATIVE"]),
      1002: replies(["POSITIVE", "UNANSWERED", "MAYBE"]),
      1003: replies(["UNANSWERED", "UNANSWERED", "POSITIVE"]),
    },
    attendances: { 1001: members.map((m, i) => ({ ...person(m), attending: i < 2 })) },
    templates: { "tpl-rehearsal": { name: "Rehearsal", typId: 1 } },
  };
}

class ApiError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function listAppointments(data, filter) {
  if (!filter.typeIds?.length) throw new ApiError(400, "typeIds is required");
  if (filter.page === undefined) throw new ApiError(400, "page is required");
  const time = (value) => Date.parse(value);
  const fromDate = filter.dateMode === "FROM_DATE";
  const earliest = fromDate ? time(filter.filterStart ?? 0) : Date.now();
  const key = filter.sortMode === "DEADLINE" ? "statusDeadline" : "start";
  const { page } = filter;

  return data.appointments
    .filter(
      (a) =>
        filter.typeIds.includes(a.typId) &&
        time(a.start) >= earliest &&
        (!filter.filterStart || time(a.start) >= time(filter.filterStart)) &&
        (!filter.filterEnd || time(a.start) <= time(filter.filterEnd)) &&
        (!filter.activationStatusList || filter.activationStatusList.includes(a.active ? "ACTIVE" : "CANCELLED")) &&
        (!filter.publishedStatus || filter.publishedStatus === "ALL" || a.published === (filter.publishedStatus === "PUBLISHED")) &&
        (!filter.tags?.length || a.tags.some((t) => filter.tags.includes(t.tag))),
    )
    .sort((a, b) => time(a[key] ?? a.start) - time(b[key] ?? b.start))
    .slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE);
}

function saveMember(data, input, isNew) {
  if (!input.mail) throw new ApiError(400, "mail is required");
  let member = data.members.find((m) => m.mail === input.mail);
  if (isNew && member) throw new ApiError(400, "already a member");
  if (!isNew && !member) throw new ApiError(404, "member not found");
  if (!member) {
    member = { kmUserId: Math.max(...data.members.map((m) => m.kmUserId)) + 1, mail: input.mail, properties: [] };
    data.members.push(member);
  }

  const { properties = [], ...fields } = input;
  Object.assign(member, fields);
  for (const { propertyExtId, ...values } of properties) {
    let property = member.properties.find((p) => p.memberPropertyExtId === propertyExtId);
    if (!property) member.properties.push((property = { memberPropertyExtId: propertyExtId }));
    Object.assign(property, values);
  }
}

function createAppointment(data, input) {
  const template = data.templates[input.appointmentTemplateExtId];
  if (!template) throw new ApiError(400, "unknown appointmentTemplateExtId");
  if (!input.creatorMail || !input.startZoned) throw new ApiError(400, "creatorMail and startZoned are required");
  const appointment = {
    id: Math.max(...data.appointments.map((a) => a.id)) + 1,
    name: input.name ?? template.name,
    description: input.description,
    typId: template.typId,
    start: input.startZoned,
    active: true,
    published: true,
    tags: [],
  };
  data.appointments.push(appointment);
  return appointment;
}

function route(data, method, path, body) {
  const [, resource, id] = path.match(/^\/api\/(v4\/att|v2\/attreal)\/m2m\/(\d+)$/) ?? [];
  if (method === "GET" && id) {
    if (!data.appointments.some((a) => a.id === Number(id))) throw new ApiError(404, "appointment not found");
    return (resource === "v4/att" ? data.replies : data.attendances)[id] ?? [];
  }
  switch (`${method} ${path}`) {
    case "GET /api/v4/org/m2m/members":
      return data.members;
    case "POST /api/v4/org/m2m/appointments":
      return listAppointments(data, body);
    case "POST /api/v4/org/m2m/addmember":
      return saveMember(data, body, true);
    case "POST /api/v4/org/m2m/updatemember":
      return saveMember(data, body, false);
    case "POST /api/v4/app/m2m/create":
      return createAppointment(data, body);
    default:
      throw new ApiError(404, "unknown operation");
  }
}

export function createMockApi({ log = () => {} } = {}) {
  const data = seed();
  return createServer(async (req, res) => {
    let text = "";
    let status = 200;
    let result;
    try {
      for await (const chunk of req.setEncoding("utf8")) text += chunk;
      if (req.headers["x-km-org-api-key"] !== MOCK_API_KEY) throw new ApiError(401, "invalid API key");
      result = route(data, req.method, req.url, text ? JSON.parse(text) : undefined);
    } catch (error) {
      status = error.status ?? 400;
      result = { error: error.message };
    }
    log(`[mock] ${req.method} ${req.url} ${text} -> ${status}`);
    // The real API answers the member write operations with an empty body.
    res.writeHead(status, { "Content-Type": "application/json" }).end(result && JSON.stringify(result));
  });
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const port = Number(process.env.MOCK_PORT || 4010);
  createMockApi({ log: console.error }).listen(port, "127.0.0.1", () =>
    console.error(`Mock API on http://127.0.0.1:${port} (API key: ${MOCK_API_KEY})`),
  );
}
