// One pass of the deadline watch: read the engine's tasks back from the CRM,
// decide what to say (src/alerts.ts) and send it. Meant to run every few
// minutes from a schedule; it stays silent when there is nothing new.

import { applyMarks, planAlerts, pruneAlertLog, type AlertLog, type TaskView } from './alerts.ts';
import type { Config } from './config.ts';
import type { HubSpotApi, WriteLog } from './hubspot.ts';
import type { Messenger } from './telegram.ts';

const RECORD_TYPE_IDS: Record<string, string> = { contact: '0-1', company: '0-2', deal: '0-3' };

/** Page of the CRM record a task thread belongs to (deal, contact or company); null without an account id. */
export function recordLink(thread: string, log: WriteLog, crm: Config['crm']): string | null {
  const typeId = RECORD_TYPE_IDS[thread.slice(0, thread.indexOf(':'))];
  const id = log.objects[thread];
  if (!crm.portal_id || !typeId || !id) return null;
  return `https://${crm.ui_domain}/contacts/${crm.portal_id}/record/${typeId}/${id}`;
}

/** HubSpot returns dates as ISO text, sometimes as milliseconds. */
function toIso(value: string | null | undefined): string | null {
  if (!value) return null;
  const ms = /^\d+$/.test(value) ? Number(value) : Date.parse(value);
  return Number.isNaN(ms) ? null : new Date(ms).toISOString();
}

export interface WatchReport {
  /** Tasks read back from the CRM. */
  tasks: number;
  sent: number;
  /** Send failure; nothing was recorded, so the next pass tries again. */
  error: string | null;
}

export async function watchDeadlines(o: {
  api: HubSpotApi;
  messenger: Messenger;
  config: Config;
  writeLog: WriteLog;
  alertLog: AlertLog;
  now: Date;
}): Promise<WatchReport> {
  const threads = Object.entries(o.writeLog.tasks);
  const records = await o.api.read('tasks', threads.map(([, t]) => t.id), ['hs_task_subject', 'hs_timestamp', 'hs_task_priority', 'hs_task_status']);
  const found = new Map(records.map((r) => [r.id, r.properties]));
  const tasks: TaskView[] = [];
  for (const [thread, written] of threads) {
    const p = found.get(written.id);
    if (!p) continue; // deleted by hand in the CRM
    tasks.push({
      id: written.id,
      subject: p.hs_task_subject ?? '',
      dueAt: toIso(p.hs_timestamp) ?? written.dueAt,
      writtenDueAt: written.dueAt,
      priority: p.hs_task_priority ?? written.priority,
      status: p.hs_task_status ?? 'NOT_STARTED',
      link: recordLink(thread, o.writeLog, o.config.crm),
    });
  }

  const report: WatchReport = { tasks: tasks.length, sent: 0, error: null };
  for (const alert of planAlerts(tasks, o.alertLog, o.now, o.config)) {
    if (alert.text) {
      try {
        await o.messenger.send(alert.text);
        report.sent++;
      } catch (error) {
        report.error = error instanceof Error ? error.message : String(error);
        break;
      }
    }
    applyMarks(o.alertLog, alert);
  }
  pruneAlertLog(o.alertLog, new Set(tasks.map((t) => t.id)), o.now, o.config);
  return report;
}
