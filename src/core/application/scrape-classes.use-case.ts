import { IGradeRepository } from '../domain/interfaces/grade-repo.interface';
import { ScrapedDiscipline } from '../domain/entities/grade';

export class ScrapeClassesUseCase {
  constructor(private gradeRepo: IGradeRepository) {}

  async execute(departmentId: string, year: string, period: string): Promise<ScrapedDiscipline[]> {
    if (!departmentId || !departmentId.trim()) {
      throw new Error('Código do departamento é obrigatório para coleta de turmas.');
    }
    return this.gradeRepo.scrapeDepartmentClasses(departmentId, year, period);
  }

  async getByCodes(codes: string[], year: string, period: string): Promise<ScrapedDiscipline[]> {
    const clean = codes.map((c) => c.trim().toUpperCase()).filter(Boolean);
    if (clean.length === 0) return [];
    if (this.gradeRepo.getClassesByCodes) {
      return this.gradeRepo.getClassesByCodes(clean, year, period);
    }
    const all = await this.gradeRepo.scrapeDepartmentClasses('ALL', year, period);
    const codeSet = new Set(clean);
    return all.filter((d) => codeSet.has(d.code.trim().toUpperCase()));
  }

  async search(
    departmentId: string,
    year: string,
    period: string,
    query: string,
  ): Promise<ScrapedDiscipline[]> {
    if (this.gradeRepo.searchClasses) {
      return this.gradeRepo.searchClasses(departmentId, year, period, query);
    }
    return this.gradeRepo.scrapeDepartmentClasses(departmentId, year, period);
  }
}
