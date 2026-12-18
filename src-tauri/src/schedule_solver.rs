use crate::grade_scraper::ScrapedClass;
use serde::{Deserialize, Serialize};
use std::collections::{HashMap, HashSet};

const MAX_SOLUTIONS: usize = 500;
const MAX_VISITED_STATES: usize = 50_000;

#[derive(Debug, Clone, Serialize, Deserialize, specta::Type)]
pub struct ScheduleOption {
    pub id: String,
    pub classes: Vec<ScrapedClass>,
    pub has_conflict: bool,
    pub conflicts: Vec<String>,
    pub score: i32,
}

#[derive(Clone, Default)]
struct SlotMask {
    low: u64,
    high: u64,
    overflow: Vec<(u8, u32)>,
}

impl SlotMask {
    fn from_class(class_item: &ScrapedClass) -> Self {
        let mut mask = Self::default();
        for slot in &class_item.schedule_slots {
            if let Some(bit) = Self::slot_bit(slot.day, slot.global_slot_index) {
                if bit < 64 {
                    mask.low |= 1u64 << bit;
                } else {
                    mask.high |= 1u64 << (bit - 64);
                }
            } else {
                let key = (slot.day, slot.global_slot_index);
                if !mask.overflow.contains(&key) {
                    mask.overflow.push(key);
                }
            }
        }
        mask
    }

    #[inline]
    fn slot_bit(day: u8, global_slot_index: u32) -> Option<u32> {
        if (1..=7).contains(&day) && global_slot_index < 18 {
            Some((day as u32 - 1) * 18 + global_slot_index)
        } else {
            None
        }
    }

    #[inline]
    fn conflicts_with(
        &self,
        occupied_low: u64,
        occupied_high: u64,
        overflow: &[(u8, u32)],
    ) -> bool {
        if (self.low & occupied_low) != 0 || (self.high & occupied_high) != 0 {
            return true;
        }
        if !self.overflow.is_empty() && !overflow.is_empty() {
            return self.overflow.iter().any(|k| overflow.contains(k));
        }
        false
    }
}

pub struct ScheduleSolver;

impl ScheduleSolver {
    /// Detecta conflitos de horário em uma lista de turmas
    pub fn find_conflicts(classes: &[ScrapedClass]) -> Vec<String> {
        let mut conflicts = Vec::new();
        let mut seen_conflicts: HashSet<String> = HashSet::new();
        let mut slot_map: HashMap<(u8, u32), &ScrapedClass> = HashMap::new();

        for class_item in classes {
            for slot in &class_item.schedule_slots {
                let key = (slot.day, slot.global_slot_index);
                if let Some(existing_class) = slot_map.get(&key) {
                    if existing_class.discipline_code != class_item.discipline_code {
                        let desc = format!(
                            "Conflito na {} ({}) entre {} (Turma {}) e {} (Turma {})",
                            slot.day_name,
                            slot.time_range,
                            existing_class.discipline_code,
                            existing_class.class_code,
                            class_item.discipline_code,
                            class_item.class_code
                        );
                        if seen_conflicts.insert(desc.clone()) {
                            conflicts.push(desc);
                        }
                    }
                } else {
                    slot_map.insert(key, class_item);
                }
            }
        }

        conflicts
    }

    /// Verifica se uma combinação de turmas não possui sobreposições de horários
    pub fn is_valid_combination(classes: &[ScrapedClass]) -> bool {
        let mut occ_low = 0u64;
        let mut occ_high = 0u64;
        let mut overflow: Vec<(u8, u32)> = Vec::new();

        for class_item in classes {
            let mask = SlotMask::from_class(class_item);
            if mask.conflicts_with(occ_low, occ_high, &overflow) {
                return false;
            }
            occ_low |= mask.low;
            occ_high |= mask.high;
            overflow.extend_from_slice(&mask.overflow);
        }

        true
    }

    /// Calcula contribuição de pontuação de uma única turma
    fn class_score(class_item: &ScrapedClass, preference_shift: Option<char>) -> i32 {
        let mut score = 0;
        for slot in &class_item.schedule_slots {
            if let Some(pref) = preference_shift {
                if slot.shift == pref {
                    score += 15;
                } else {
                    score -= 5;
                }
            }

            // Prioriza horários que não sejam isolados
            score += match slot.shift {
                'M' => 10,
                'T' => 8,
                'N' => 6,
                _ => 0,
            };
        }
        score
    }

    /// Gera opções de grade viáveis sem colisão usando backtracking com poda por bitmask.
    /// Ordena disciplinas mais restritivas primeiro (fail-first) e turmas mais bem pontuadas primeiro.
    pub fn solve(
        candidate_classes: Vec<ScrapedClass>,
        preference_shift: Option<char>,
    ) -> Vec<ScheduleOption> {
        // Agrupa as turmas candidatas por disciplina preservando ordem determinística
        let mut by_discipline: HashMap<String, Vec<(ScrapedClass, SlotMask, i32)>> = HashMap::new();
        for class_item in candidate_classes {
            let mask = SlotMask::from_class(&class_item);
            let score = Self::class_score(&class_item, preference_shift);
            by_discipline
                .entry(class_item.discipline_code.clone())
                .or_default()
                .push((class_item, mask, score));
        }

        if by_discipline.is_empty() {
            return Vec::new();
        }

        let mut discipline_groups: Vec<Vec<(ScrapedClass, SlotMask, i32)>> =
            by_discipline.into_values().collect();

        // Ordena cada grupo por maior score (melhores opções encontradas primeiro)
        for group in &mut discipline_groups {
            group.sort_by_key(|(_, _, score)| std::cmp::Reverse(*score));
        }
        // Disciplinas com menos opções primeiro reduzem o fator de ramificação (fail-first)
        discipline_groups.sort_by_key(|g| g.len());

        struct SearchCtx<'a> {
            groups: &'a [Vec<(ScrapedClass, SlotMask, i32)>],
            chosen: Vec<usize>,
            overflow: Vec<(u8, u32)>,
            solutions: Vec<(Vec<usize>, i32)>,
            visited: usize,
        }

        fn backtrack(
            ctx: &mut SearchCtx<'_>,
            depth: usize,
            occ_low: u64,
            occ_high: u64,
            score_acc: i32,
        ) {
            if ctx.solutions.len() >= MAX_SOLUTIONS || ctx.visited >= MAX_VISITED_STATES {
                return;
            }
            ctx.visited += 1;

            if depth == ctx.groups.len() {
                ctx.solutions.push((ctx.chosen.clone(), score_acc));
                return;
            }

            let group = &ctx.groups[depth];
            for (opt_idx, (_, mask, opt_score)) in group.iter().enumerate() {
                if mask.conflicts_with(occ_low, occ_high, &ctx.overflow) {
                    continue;
                }
                let prev_overflow_len = ctx.overflow.len();
                if !mask.overflow.is_empty() {
                    ctx.overflow.extend_from_slice(&mask.overflow);
                }
                ctx.chosen.push(opt_idx);
                backtrack(
                    ctx,
                    depth + 1,
                    occ_low | mask.low,
                    occ_high | mask.high,
                    score_acc + opt_score,
                );
                ctx.chosen.pop();
                ctx.overflow.truncate(prev_overflow_len);

                if ctx.solutions.len() >= MAX_SOLUTIONS || ctx.visited >= MAX_VISITED_STATES {
                    return;
                }
            }
        }

        let mut ctx = SearchCtx {
            groups: &discipline_groups,
            chosen: Vec::with_capacity(discipline_groups.len()),
            overflow: Vec::new(),
            solutions: Vec::new(),
            visited: 0,
        };

        backtrack(&mut ctx, 0, 0, 0, 100);

        let mut valid_options: Vec<ScheduleOption> = ctx
            .solutions
            .into_iter()
            .enumerate()
            .map(|(idx, (choice_indices, score))| {
                let classes = choice_indices
                    .into_iter()
                    .enumerate()
                    .map(|(g_idx, opt_idx)| discipline_groups[g_idx][opt_idx].0.clone())
                    .collect();
                ScheduleOption {
                    id: format!("opt-{}", idx + 1),
                    classes,
                    has_conflict: false,
                    conflicts: Vec::new(),
                    score,
                }
            })
            .collect();

        // Ordena por maior pontuação (melhor adequação de horários e preferências)
        valid_options.sort_by_key(|b| std::cmp::Reverse(b.score));

        valid_options
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::grade_scraper::ScheduleSlot;

    fn make_class(disc: &str, code: &str, slots: &[(u8, u32, char)]) -> ScrapedClass {
        ScrapedClass {
            id: format!("{disc}-{code}"),
            discipline_code: disc.to_string(),
            discipline_name: disc.to_string(),
            class_code: code.to_string(),
            teachers: vec![],
            classroom: String::new(),
            schedule_code: String::new(),
            schedule_description: None,
            date_range: None,
            schedule_slots: slots
                .iter()
                .map(|&(day, idx, shift)| ScheduleSlot {
                    day,
                    day_name: format!("Dia {day}"),
                    shift,
                    period: (idx % 6) as u8 + 1,
                    time_range: format!("slot-{idx}"),
                    global_slot_index: idx,
                })
                .collect(),
            vacancies: None,
            occupied: None,
        }
    }

    #[test]
    fn finds_valid_schedule_even_with_many_conflicting_candidates() {
        // 30 turmas conflitantes no slot (2, 1) para A e B + 1 combinação válida no slot (4, 5)
        let mut candidates = Vec::new();
        for i in 0..30 {
            candidates.push(make_class("MAT0025", &format!("A{i}"), &[(2, 1, 'M')]));
            candidates.push(make_class("CIC0004", &format!("B{i}"), &[(2, 1, 'M')]));
        }
        candidates.push(make_class("CIC0004", "VALID", &[(4, 5, 'T')]));

        let solutions = ScheduleSolver::solve(candidates, Some('T'));
        assert!(
            !solutions.is_empty(),
            "Deve encontrar combinação sem conflito mesmo com >500 pares conflitantes"
        );
        assert!(solutions
            .iter()
            .all(|opt| ScheduleSolver::is_valid_combination(&opt.classes)));
    }
}
