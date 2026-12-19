import type { FeedItem, PlatformType, FeedItemType } from '../entities/feed-item';
import type {
  Course,
  CourseAssociation,
  CourseDocumentNotification,
} from '../entities/course';

export interface FeedFilterOptions {
  platform?: PlatformType | 'all';
  itemType?: FeedItemType | 'all';
  searchQuery?: string;
  courseCode?: string;
  courseCodes?: string[];
  courseNames?: string[];
  includeArchived?: boolean;
  onlyArchived?: boolean;
}

export interface FeedItemStateUpdate {
  id: string;
  isCompleted: boolean;
  isArchived: boolean;
}

export interface IFeedRepository {
  getItems(filters?: FeedFilterOptions): Promise<FeedItem[]>;
  saveItems(items: FeedItem[]): Promise<void>;
  markItemAsCompleted(id: string, isCompleted: boolean): Promise<void>;
  markItemsAsCompletedBatch?(ids: string[], isCompleted: boolean): Promise<void>;
  archiveItem(id: string, isArchived: boolean): Promise<void>;
  archiveItemsBatch?(ids: string[], isArchived: boolean): Promise<void>;
  autoArchiveItems?(ids: string[]): Promise<void>;
  deleteItem(id: string): Promise<void>;
  deleteItemsBatch?(ids: string[]): Promise<void>;
  applyFeedStatesBatch?(states: FeedItemStateUpdate[]): Promise<void>;
  getCourses(): Promise<Course[]>;
  saveCourses(courses: Course[]): Promise<void>;
  getAssociations(): Promise<CourseAssociation[]>;
  saveAssociation(association: CourseAssociation): Promise<void>;
  saveAssociationsBatch?(associations: CourseAssociation[]): Promise<void>;
  getUnreadDocumentNotifications?(): Promise<CourseDocumentNotification[]>;
  dismissDocumentNotification?(id: string): Promise<void>;
  dismissDocumentNotificationsByCourse?(courseId: string): Promise<void>;
  clear(): Promise<void>;
}
