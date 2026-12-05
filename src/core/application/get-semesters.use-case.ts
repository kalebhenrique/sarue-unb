import type { IGradeRepository } from '../domain/interfaces/grade-repo.interface';
import { deriveDefaultSemesters, type SemesterOption } from '../domain/entities/grade';

export class GetSemestersUseCase {
  constructor(private gradeRepo: IGradeRepository) {}

  async execute(): Promise<SemesterOption[]> {
    if (this.gradeRepo.getSemesters) {
      return this.gradeRepo.getSemesters();
    }
    return deriveDefaultSemesters();
  }
}
