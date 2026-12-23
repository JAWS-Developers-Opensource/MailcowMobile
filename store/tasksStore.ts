import type { Task, TaskFields } from '../types';
import { calendarService } from './calendarStore';
import { createCollectionStore } from './collectionStore';

const byDueDate = (a: Task, b: Task) =>
  (a.dueDate ?? '9999').localeCompare(b.dueDate ?? '9999') || a.title.localeCompare(b.title);

export const useTasksStore = createCollectionStore<Task, TaskFields>(() => {
  const service = calendarService();
  return {
    collections: () => service.getTaskLists(),
    items: (list) => service.getTasks(list),
    create: (list, fields) => service.createTask(list, fields),
    update: (task, fields) => service.updateTask(task, fields),
    remove: (task) => service.deleteTask(task),
  };
}, byDueDate);
