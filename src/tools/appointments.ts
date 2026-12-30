import type { McpServer } from "@modelcontextprotocol/server";
import * as z from "zod";
import type { KonzertmeisterClient } from "../client.js";
import { dateTime, json, READ_ONLY, whenConfirmed } from "./common.js";

const APPOINTMENT_TYPES = {
  rehearsal: 1,
  performance: 2,
  other: 3,
  rehearsalRequest: 4,
  performanceRequest: 5,
  information: 6,
} as const;

type AppointmentType = keyof typeof APPOINTMENT_TYPES;

const appointmentId = z.object({
  appointmentId: z.number().int().positive().describe("Appointment id, as returned by list_appointments"),
});

export function registerAppointmentTools(server: McpServer, client: KonzertmeisterClient, enableWrite: boolean): void {
  server.registerTool(
    "list_appointments",
    {
      title: "List appointments",
      description:
        "List appointments of the association, filtered by type, date, status and tags. Results are paginated.",
      inputSchema: z.object({
        types: z
          .array(z.enum(Object.keys(APPOINTMENT_TYPES) as [AppointmentType, ...AppointmentType[]]))
          .min(1)
          .optional()
          .describe("Appointment types to include. Defaults to all."),
        dateMode: z
          .enum(["UPCOMING", "FROM_DATE"])
          .optional()
          .describe("Use FROM_DATE together with filterStart to query from a given date."),
        filterStart: dateTime.optional(),
        filterEnd: dateTime.optional(),
        activationStatusList: z.array(z.enum(["ACTIVE", "CANCELLED"])).optional(),
        publishedStatus: z.enum(["ALL", "PUBLISHED", "UNPUBLISHED"]).optional(),
        tags: z.array(z.string()).optional(),
        sortMode: z.enum(["STARTDATE", "DEADLINE"]).optional(),
        page: z.number().int().min(0).optional().describe("Page number for further results"),
      }),
      annotations: READ_ONLY,
    },
    async ({ types, ...filter }) => {
      const typeIds = (types ?? (Object.keys(APPOINTMENT_TYPES) as AppointmentType[])).map(
        (type) => APPOINTMENT_TYPES[type],
      );
      // The API rejects requests without a page, although its specification marks it optional.
      return json(await client.post("/api/v4/org/m2m/appointments", { page: 0, ...filter, typeIds }));
    },
  );

  server.registerTool(
    "get_appointment_replies",
    {
      title: "Get appointment replies",
      description: "Get the members' replies (accepted, declined, maybe, unanswered) for an appointment.",
      inputSchema: appointmentId,
      annotations: READ_ONLY,
    },
    async ({ appointmentId }) => json(await client.get(`/api/v4/att/m2m/${appointmentId}`)),
  );

  server.registerTool(
    "get_appointment_attendances",
    {
      title: "Get appointment attendances",
      description: "Get the documented actual attendance of an appointment (who really showed up).",
      inputSchema: appointmentId,
      annotations: READ_ONLY,
    },
    async ({ appointmentId }) => json(await client.get(`/api/v2/attreal/m2m/${appointmentId}`)),
  );

  if (!enableWrite) return;

  server.registerTool(
    "create_appointment",
    {
      title: "Create appointment from template",
      description: "Create a new appointment based on an existing appointment template.",
      inputSchema: z.object({
        appointmentTemplateExtId: z
          .string()
          .min(1)
          .describe("External id of the template, shown in the template details in the web app"),
        creatorMail: z
          .email()
          .describe("Account shown as creator. It needs permission to create appointments for the group."),
        startZoned: dateTime,
        name: z.string().optional(),
        description: z.string().optional(),
      }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true },
    },
    async (input, ctx) =>
      whenConfirmed(ctx, "Create this appointment", input, async () =>
        json(await client.post("/api/v4/app/m2m/create", input)),
      ),
  );
}
