import type { FeedItem } from '../domain/entities/feed-item';
import type {
  Course,
  CourseAssociation,
  CourseDocumentNotification,
} from '../domain/entities/course';
import type {
  IFeedRepository,
  FeedFilterOptions,
  FeedItemStateUpdate,
} from '../domain/interfaces/feed-repo.interface';

export class InMemoryFeedRepository implements IFeedRepository {
  private items: Map<string, FeedItem> = new Map();
  private manuallyUnarchivedIds: Set<string> = new Set();
  private courses: Map<string, Course> = new Map();
  private associations: Map<string, CourseAssociation> = new Map();
  private documentNotifications: Map<string, CourseDocumentNotification> = new Map();

  async getItems(filters?: FeedFilterOptions): Promise<FeedItem[]> {
    let result = Array.from(this.items.values());

    // Filtragem padrão de itens arquivados
    if (filters?.onlyArchived) {
      result = result.filter((item) => Boolean(item.isArchived));
    } else if (!filters?.includeArchived) {
      result = result.filter((item) => !item.isArchived);
    }

    if (filters) {
      if (filters.platform && filters.platform !== 'all') {
        result = result.filter((item) => item.platform === filters.platform);
      }

      if (filters.itemType && filters.itemType !== 'all') {
        result = result.filter((item) => item.itemType === filters.itemType);
      }

      if (filters.courseCode) {
        result = result.filter((item) => item.courseCode === filters.courseCode);
      }

      if (filters.courseCodes && filters.courseCodes.length > 0) {
        result = result.filter((item) => item.courseCode && filters.courseCodes!.includes(item.courseCode));
      }

      if (filters.courseNames && filters.courseNames.length > 0) {
        result = result.filter((item) => filters.courseNames!.includes(item.courseName));
      }

      if (filters.searchQuery && filters.searchQuery.trim().length > 0) {
        const query = filters.searchQuery.toLowerCase();
        result = result.filter(
          (item) =>
            item.title.toLowerCase().includes(query) ||
            item.content.toLowerCase().includes(query) ||
            item.courseName.toLowerCase().includes(query)
        );
      }
    }

    return result;
  }

  async saveItems(newItems: FeedItem[]): Promise<void> {
    const teamsApiCourseKeys = new Set<string>();
    for (const item of newItems) {
      if (item.platform === 'teams' && item.id.startsWith('teams-post-')) {
        if (item.courseName) teamsApiCourseKeys.add(item.courseName.toLowerCase());
        if (item.courseCode) teamsApiCourseKeys.add(item.courseCode.toLowerCase());
      }
    }

    if (teamsApiCourseKeys.size > 0) {
      for (const [id, existing] of this.items.entries()) {
        if (
          existing.platform === 'teams' &&
          id.startsWith('teams-dom-') &&
          (teamsApiCourseKeys.has((existing.courseName || '').toLowerCase()) ||
            teamsApiCourseKeys.has((existing.courseCode || '').toLowerCase()))
        ) {
          this.items.delete(id);
        }
      }
    }

    for (const item of newItems) {
      const existing = this.items.get(item.id);
      this.items.set(item.id, {
        ...item,
        semester: item.semester ?? existing?.semester,
        isCompleted: Boolean(existing?.isCompleted || item.isCompleted),
        isArchived: Boolean(existing?.isArchived || item.isArchived),
      });
    }
  }

  async markItemAsCompleted(id: string, isCompleted: boolean): Promise<void> {
    const existing = this.items.get(id);
    if (existing) {
      this.items.set(id, { ...existing, isCompleted });
    }
  }

  async markItemsAsCompletedBatch(ids: string[], isCompleted: boolean): Promise<void> {
    for (const id of ids) {
      await this.markItemAsCompleted(id, isCompleted);
    }
  }

  async archiveItem(id: string, isArchived: boolean): Promise<void> {
    const existing = this.items.get(id);
    if (existing) {
      this.items.set(id, { ...existing, isArchived });
    }
    if (isArchived) {
      this.manuallyUnarchivedIds.delete(id);
    } else {
      this.manuallyUnarchivedIds.add(id);
    }
  }

  async archiveItemsBatch(ids: string[], isArchived: boolean): Promise<void> {
    for (const id of ids) {
      await this.archiveItem(id, isArchived);
    }
  }

  async autoArchiveItems(ids: string[]): Promise<void> {
    for (const id of ids) {
      if (this.manuallyUnarchivedIds.has(id)) continue;
      const existing = this.items.get(id);
      if (existing && !existing.isArchived) {
        this.items.set(id, { ...existing, isArchived: true });
      }
    }
  }

  async deleteItem(id: string): Promise<void> {
    this.items.delete(id);
    this.manuallyUnarchivedIds.delete(id);
  }

  async deleteItemsBatch(ids: string[]): Promise<void> {
    for (const id of ids) {
      await this.deleteItem(id);
    }
  }

  async applyFeedStatesBatch(states: FeedItemStateUpdate[]): Promise<void> {
    for (const state of states) {
      await this.markItemAsCompleted(state.id, state.isCompleted);
      await this.archiveItem(state.id, state.isArchived);
    }
  }

  async getCourses(): Promise<Course[]> {
    return Array.from(this.courses.values());
  }

  async saveCourses(newCourses: Course[]): Promise<void> {
    const detectedAt = new Date().toISOString();
    const hasSigaaCourses = newCourses.some((c) => c.platform === 'sigaa');
    const hasTeamsCourses = newCourses.some((c) => c.platform === 'teams');
    const nextSigaaIds = new Set(
      newCourses.filter((c) => c.platform === 'sigaa').map((c) => c.id),
    );
    const nextTeamsIds = new Set(
      newCourses.filter((c) => c.platform === 'teams').map((c) => c.id),
    );

    for (const course of newCourses) {
      const existing = this.courses.get(course.id);
      if (
        course.platform === 'sigaa' &&
        Array.isArray(course.documents) &&
        existing?.documents !== undefined
      ) {
        const prevIds = new Set(existing.documents.map((d) => d.id));
        for (const doc of course.documents) {
          if (!prevIds.has(doc.id) && !this.documentNotifications.has(doc.id)) {
            this.documentNotifications.set(doc.id, {
              id: doc.id,
              courseId: course.id,
              courseCode: course.code,
              courseName: course.name,
              turmaId: doc.turmaId,
              sigaaId: doc.sigaaId ?? null,
              documentId: doc.id,
              documentTitle: doc.title,
              topicTitle: doc.topicTitle ?? null,
              detectedAt,
            });
          }
        }
      }
      this.courses.set(course.id, { ...course });
    }

    if (hasSigaaCourses) {
      for (const [id, existing] of this.courses.entries()) {
        if (existing.platform === 'sigaa' && !nextSigaaIds.has(id)) {
          this.courses.delete(id);
        }
      }
    }

    if (hasTeamsCourses) {
      for (const [id, existing] of this.courses.entries()) {
        if (existing.platform === 'teams' && !nextTeamsIds.has(id)) {
          this.courses.delete(id);
        }
      }
    }
  }

  async getUnreadDocumentNotifications(): Promise<CourseDocumentNotification[]> {
    return Array.from(this.documentNotifications.values());
  }

  async dismissDocumentNotification(id: string): Promise<void> {
    this.documentNotifications.delete(id);
  }

  async dismissDocumentNotificationsByCourse(courseId: string): Promise<void> {
    for (const [id, item] of this.documentNotifications.entries()) {
      if (item.courseId === courseId) {
        this.documentNotifications.delete(id);
      }
    }
  }

  async getAssociations(): Promise<CourseAssociation[]> {
    return Array.from(this.associations.values());
  }

  async saveAssociation(association: CourseAssociation): Promise<void> {
    this.associations.set(association.aprenderCourseId, {
      ...association,
      updatedAt: association.updatedAt || new Date().toISOString(),
    });
  }

  async saveAssociationsBatch(associations: CourseAssociation[]): Promise<void> {
    for (const association of associations) {
      await this.saveAssociation(association);
    }
  }

  async clear(): Promise<void> {
    this.items.clear();
    this.courses.clear();
    this.associations.clear();
    this.documentNotifications.clear();
  }
}

