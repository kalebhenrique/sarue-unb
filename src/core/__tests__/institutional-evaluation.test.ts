import { describe, it, expect } from 'vitest';
import {
  cleanQuestionPrompt,
  countAnsweredQuestions,
  countSigaaCommentBytes,
  extractRatingScale,
  getAvailableEvaluations,
  getCommentTargets,
  shouldShowEvaluationReminderModal,
  updateEvaluationAnswers,
  type InstitutionalEvaluation,
  type InstitutionalQuestionnaire,
} from '@/core';

const sampleEvaluation: InstitutionalEvaluation = {
  sigaaId: 42,
  semester: '2026.2',
  title: 'Avaliação da Docência pelo Aluno',
  respondentProfile: 'Discente',
  distanceLearning: false,
  responseStartsOn: '2026-12-01',
  responseEndsOn: '2026-12-20',
  answered: false,
};

describe('institutional-evaluation domain utils', () => {
  it('filters only open and unanswered evaluations', () => {
    const items: InstitutionalEvaluation[] = [
      sampleEvaluation,
      { ...sampleEvaluation, sigaaId: 43, answered: true },
      { ...sampleEvaluation, sigaaId: 44, responseEndsOn: '2026-12-05' },
    ];
    const open = getAvailableEvaluations(items, '2026-12-10');
    expect(open.map((e) => e.sigaaId)).toEqual([42]);
  });

  it('never shows reminder modal on first app open, shows on second, respects dismiss, and reappears on last day', () => {
    // 1st open -> never shows
    expect(
      shouldShowEvaluationReminderModal({
        evaluation: sampleEvaluation,
        today: '2026-12-10',
        appOpenCount: 1,
        reminderState: { dismissed: false, lastDayDismissed: false },
      }),
    ).toBe(false);

    // 2nd open -> shows
    expect(
      shouldShowEvaluationReminderModal({
        evaluation: sampleEvaluation,
        today: '2026-12-10',
        appOpenCount: 2,
        reminderState: { dismissed: false, lastDayDismissed: false },
      }),
    ).toBe(true);

    // Dismissed mid-period -> does not show
    expect(
      shouldShowEvaluationReminderModal({
        evaluation: sampleEvaluation,
        today: '2026-12-15',
        appOpenCount: 5,
        reminderState: { dismissed: true, lastDayDismissed: false },
      }),
    ).toBe(false);

    // Dismissed, but last day -> reappears once
    expect(
      shouldShowEvaluationReminderModal({
        evaluation: sampleEvaluation,
        today: '2026-12-20',
        appOpenCount: 6,
        reminderState: { dismissed: true, lastDayDismissed: false },
      }),
    ).toBe(true);

    // Dismissed on last day -> does not reappear
    expect(
      shouldShowEvaluationReminderModal({
        evaluation: sampleEvaluation,
        today: '2026-12-20',
        appOpenCount: 7,
        reminderState: { dismissed: true, lastDayDismissed: true },
      }),
    ).toBe(false);

    // Answered -> never shows
    expect(
      shouldShowEvaluationReminderModal({
        evaluation: { ...sampleEvaluation, answered: true },
        today: '2026-12-20',
        appOpenCount: 7,
        reminderState: { dismissed: false, lastDayDismissed: false },
      }),
    ).toBe(false);
  });

  it('cleans question prompts and counts SIGAA ISO-8859-1 bytes', () => {
    expect(
      cleanQuestionPrompt('1.2 A professora / O professor demonstrou domínio?'),
    ).toBe('O docente demonstrou domínio?');
    expect(countSigaaCommentBytes('Ótimo 👍')).toBe(6 + '&#128077;'.length);
  });

  it('tracks answer diffs and extracts 0-10 + N/A rating scale', () => {
    const choices = [
      ...Array.from({ length: 11 }, (_, i) => ({
        value: String(i),
        label: String(i),
      })),
      { value: '-1', label: 'N/A' },
    ];
    const questionnaire: InstitutionalQuestionnaire = {
      evaluation: sampleEvaluation,
      instructions: null,
      targets: [
        {
          classroomSigaaId: 999,
          classroomLabel: 'CIC0004 - T01',
          instructor: 'MARIA SILVA',
          questions: [
            {
              prompt: '1.1 Clareza nas aulas',
              field: 'q_1',
              choices,
              answer: '8',
            },
          ],
        },
      ],
      comments: [
        {
          label: 'CIC0004 - MARIA SILVA',
          field: 'c_1',
          text: null,
          instructorField: null,
          instructorAnswer: null,
          instructorChoices: [],
        },
      ],
    };

    const scale = extractRatingScale(questionnaire.targets[0].questions[0]);
    expect(scale?.numbers).toHaveLength(11);
    expect(scale?.notApplicable.value).toBe('-1');

    const edits1 = updateEvaluationAnswers(questionnaire, {}, { q_1: '10' });
    expect(edits1).toEqual({ q_1: '10' });

    const edits2 = updateEvaluationAnswers(questionnaire, edits1, { q_1: '8' });
    expect(edits2).toEqual({});

    expect(countAnsweredQuestions(questionnaire.targets[0], edits1)).toBe(1);
    expect(
      getCommentTargets(questionnaire.comments[0], questionnaire.targets),
    ).toHaveLength(1);
  });
});
