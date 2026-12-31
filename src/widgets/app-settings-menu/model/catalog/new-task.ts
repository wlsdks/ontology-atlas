import { reportOnOff } from '@/shared/lib/preferences/report-preference';
import { ticketOnOff } from '@/shared/lib/preferences/ticket-preference';
import { settingPreference } from '@/shared/lib/settings/setting-preference';
import type { SettingsCatalogEntry } from '@/shared/lib/settings/settings-entry';
import { switchName } from '@/shared/lib/settings/value-names';
import { startsTasks } from '@/shared/lib/started-work/starts-tasks';

import { newTaskPreference, newTaskValueName, shownChoices, shownProjectName } from '../new-task-values';

/** A project's own rows are drawn once what it keeps is told. */
const isProjectShown = (): boolean => startsTasks() && shownChoices() !== null;

const report = settingPreference(reportOnOff);
const ticket = settingPreference(ticketOnOff);

export const NEW_TASK_CATALOG: readonly SettingsCatalogEntry[] = [
  {
    id: 'new-task-starting-point',
    section: 'newTask',
    labelKey: 'settingsGathered.newTask.base',
    keywordsKey: 'settingsGathered.newTask.baseKeywords',
    preference: newTaskPreference('starting-point'),
    valueName: newTaskValueName('settingsGathered.newTask.automatic'),
    scopeName: shownProjectName,
    available: isProjectShown,
  },
  {
    id: 'new-task-prefix',
    section: 'newTask',
    labelKey: 'settingsGathered.newTask.prefix',
    keywordsKey: 'settingsGathered.newTask.prefixKeywords',
    preference: newTaskPreference('prefix'),
    valueName: newTaskValueName('settingsGathered.newTask.noPrefix'),
    scopeName: shownProjectName,
    available: isProjectShown,
  },
  {
    id: 'new-task-place',
    section: 'newTask',
    labelKey: 'settingsGathered.newTask.place',
    keywordsKey: 'settingsGathered.newTask.placeKeywords',
    preference: newTaskPreference('place'),
    valueName: newTaskValueName('settingsGathered.newTask.beside'),
    scopeName: shownProjectName,
    available: isProjectShown,
  },
  {
    id: 'new-task-ticket',
    section: 'newTask',
    labelKey: 'settingsGathered.newTask.ticket',
    keywordsKey: 'settingsGathered.newTask.ticketKeywords',
    preference: { ...ticket, isChanged: () => startsTasks() && ticket.isChanged() },
    valueName: switchName('settingsGathered.on', 'settingsGathered.off'),
    available: startsTasks,
  },
  {
    id: 'new-task-report',
    section: 'newTask',
    labelKey: 'settingsGathered.newTask.report',
    keywordsKey: 'settingsGathered.newTask.reportKeywords',
    preference: { ...report, isChanged: () => startsTasks() && report.isChanged() },
    valueName: switchName('settingsGathered.on', 'settingsGathered.off'),
    available: startsTasks,
  },
];
