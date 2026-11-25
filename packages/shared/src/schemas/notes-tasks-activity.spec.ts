import { describe, expect, it } from 'vitest';
import {
  activityCursorSchema,
  createNoteSchema,
  createTaskSchema,
  listActivityQuerySchema,
  listNotesQuerySchema,
  listTasksQuerySchema,
  taskVersionActionSchema,
  updateTaskSchema,
} from '../index';

const UUID_A = '11111111-1111-4111-8111-111111111111';
const UUID_B = '22222222-2222-4222-8222-222222222222';

describe('Phase 2G shared schemas (notes, tasks, activity)', () => {
  describe('notes', () => {
    it('requires exactly one target on createNoteSchema and listNotesQuerySchema', () => {
      expect(
        createNoteSchema.safeParse({ deal_id: UUID_A, body: 'Follow up tomorrow' }).success,
      ).toBe(true);
      expect(
        createNoteSchema.safeParse({ body: 'Orphan note' }).success,
      ).toBe(false);
      expect(
        createNoteSchema.safeParse({
          deal_id: UUID_A,
          person_id: UUID_B,
          body: 'Two targets',
        }).success,
      ).toBe(false);

      expect(listNotesQuerySchema.safeParse({ person_id: UUID_A }).success).toBe(true);
      expect(listNotesQuerySchema.safeParse({}).success).toBe(false);
      expect(
        listNotesQuerySchema.safeParse({ deal_id: UUID_A, company_id: UUID_B }).success,
      ).toBe(false);
    });

    it('rejects whitespace-only note bodies', () => {
      expect(
        createNoteSchema.safeParse({ deal_id: UUID_A, body: '   \n\t  ' }).success,
      ).toBe(false);
    });
  });

  describe('tasks', () => {
    it('supports standalone, single-linked, and multi-linked tasks', () => {
      expect(createTaskSchema.safeParse({ title: 'Call client' }).success).toBe(true);
      expect(
        createTaskSchema.safeParse({
          title: 'Send contract',
          deal_id: UUID_A,
          person_id: UUID_B,
          due_date: '2026-12-01',
          due_at: '2026-12-01T15:00:00Z',
        }).success,
      ).toBe(true);
    });

    it('requires due_date when due_at is provided and rejects invalid calendar dates', () => {
      expect(
        createTaskSchema.safeParse({
          title: 'Missing date',
          due_at: '2026-12-01T15:00:00Z',
        }).success,
      ).toBe(false);

      expect(
        createTaskSchema.safeParse({
          title: 'Invalid leap date',
          due_date: '2025-02-29',
        }).success,
      ).toBe(false);

      expect(
        updateTaskSchema.safeParse({
          due_date: null,
          due_at: '2026-12-01T15:00:00Z',
          expected_version: 1,
        }).success,
      ).toBe(false);
    });

    it('requires expected_version >= 1 on task mutations and coerces query flags', () => {
      expect(taskVersionActionSchema.safeParse({ expected_version: 0 }).success).toBe(false);
      expect(taskVersionActionSchema.safeParse({ expected_version: 2 }).success).toBe(true);

      const parsed = listTasksQuerySchema.parse({
        overdue: 'true',
        include_archived_parents: 'false',
      });
      expect(parsed.overdue).toBe(true);
      expect(parsed.include_archived_parents).toBe(false);
    });
  });

  describe('activity', () => {
    it('validates versioned cursor v=1 and rejects tampered/unknown versions', () => {
      expect(
        activityCursorSchema.safeParse({
          v: 1,
          occurredAt: '2026-11-26T00:00:00.000Z',
          source: 'stage_history',
          id: UUID_A,
        }).success,
      ).toBe(true);

      expect(
        activityCursorSchema.safeParse({
          v: 2,
          occurredAt: '2026-11-26T00:00:00.000Z',
          source: 'activity_event',
          id: UUID_A,
        }).success,
      ).toBe(false);

      const query = listActivityQuerySchema.parse({
        entity_type: 'deal',
        entity_id: UUID_A,
      });
      expect(query.filter).toBe('all');
      expect(query.limit).toBe(25);
    });
  });
});
