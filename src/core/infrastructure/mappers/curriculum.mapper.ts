import type {
  CurriculumDiscipline,
  CurriculumElectiveGroup,
  CurriculumStructure,
} from '../../domain/entities/course';

export const sharedDisciplineNameMap = new Map<string, string>();

export interface RawCurriculumDisciplineDto {
  code: string;
  name: string;
  workload_hours: number;
  level?: number | null;
  nature: string;
  prerequisites_raw?: string | null;
  prerequisites?: string[];
  corequisites_raw?: string | null;
  corequisites?: string[];
  equivalences_raw?: string | null;
  equivalences?: string[];
  last_offered?: string | null;
}

export interface RawCurriculumElectiveGroupDto {
  name: string;
  min_hours?: number | null;
  total_hours?: number | null;
  disciplines?: RawCurriculumDisciplineDto[];
}

export interface RawCurriculumStructureDto {
  id: string;
  course_id: string;
  course_name: string;
  code: string;
  created_year?: string | null;
  status: string;
  shift?: string | null;
  total_hours?: number | null;
  min_elective_hours?: number | null;
  max_elective_hours?: number | null;
  min_complementary_hours?: number | null;
  mandatory_disciplines?: RawCurriculumDisciplineDto[];
  elective_disciplines?: RawCurriculumDisciplineDto[];
  complementary_disciplines?: RawCurriculumDisciplineDto[];
  elective_groups?: RawCurriculumElectiveGroupDto[];
}

export function mapCurriculumDisciplineDto(
  d: RawCurriculumDisciplineDto,
): CurriculumDiscipline {
  if (d.code && d.name && !sharedDisciplineNameMap.has(d.code)) {
    sharedDisciplineNameMap.set(d.code, d.name);
  }
  return {
    code: d.code,
    name: d.name,
    workloadHours: d.workload_hours,
    level: d.level ?? undefined,
    nature: d.nature as CurriculumDiscipline['nature'],
    prerequisitesRaw: d.prerequisites_raw ?? undefined,
    prerequisites: d.prerequisites || [],
    corequisitesRaw: d.corequisites_raw ?? undefined,
    corequisites: d.corequisites || [],
    equivalencesRaw: d.equivalences_raw ?? undefined,
    equivalences: d.equivalences || [],
    ...(d.last_offered ? { lastOffered: d.last_offered } : {}),
  };
}

function mapElectiveGroupDto(
  g: RawCurriculumElectiveGroupDto,
): CurriculumElectiveGroup {
  const disciplines = (g.disciplines || []).map(mapCurriculumDisciplineDto);
  const totalHours =
    typeof g.total_hours === 'number' && g.total_hours > 0
      ? g.total_hours
      : disciplines.reduce((acc, d) => acc + d.workloadHours, 0);
  return {
    name: g.name,
    minHours: typeof g.min_hours === 'number' ? g.min_hours : 0,
    totalHours,
    disciplines,
  };
}

export function mapCurriculumStructureDto(
  c: RawCurriculumStructureDto,
): CurriculumStructure {
  const electiveGroups = (c.elective_groups || [])
    .map(mapElectiveGroupDto)
    .filter((g) => g.name && g.disciplines.length > 0);
  return {
    id: c.id,
    courseId: c.course_id,
    courseName: c.course_name,
    code: c.code,
    createdYear: c.created_year ?? undefined,
    status: c.status,
    shift: c.shift ?? undefined,
    totalHours: c.total_hours ?? undefined,
    minElectiveHours: c.min_elective_hours ?? undefined,
    maxElectiveHours: c.max_elective_hours ?? undefined,
    minComplementaryHours: c.min_complementary_hours ?? undefined,
    mandatoryDisciplines: (c.mandatory_disciplines || []).map(
      mapCurriculumDisciplineDto,
    ),
    electiveDisciplines: (c.elective_disciplines || []).map(
      mapCurriculumDisciplineDto,
    ),
    complementaryDisciplines: (c.complementary_disciplines || []).map(
      mapCurriculumDisciplineDto,
    ),
    ...(electiveGroups.length > 0 ? { electiveGroups } : {}),
  };
}

export function mapCurriculaDtos(
  dtos: RawCurriculumStructureDto[],
): CurriculumStructure[] {
  return dtos.map(mapCurriculumStructureDto);
}
