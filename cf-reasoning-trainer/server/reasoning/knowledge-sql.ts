// Reused by retrieval and coverage: one current shared source per key. A revoked
// latest source cannot silently fall back to an older authorization.
// `permitted` is the analyzable rule: processing allowed and not revoked. Older
// kinds also need sharing_allowed, as in Phase 4; a licensed-dataset statement is
// never shareable, so its text is never displayable, but it may be analyzed.
// Proof review stays limited to shareable statements, matching reviewProof.
// Tiers (Phase 5A-0): test_verified is machine verification for licensed-dataset
// analyses (complete, non-fail critique, official tests passed for this exact
// hash). For those rows training_ready is test_verified plus a passing post-attempt
// training review that is the latest review decision; for every other kind it is
// unchanged from Phase 4. tests/reasoning-trust.test.ts pins every combination.
export function knowledgeCtes(includeSynthetic = false) {
  return `source as (
    select distinct on (s.problem_key) s.* from problem_statements s
    where s.scope='shared' and s.source_kind in (${includeSynthetic ? "'operator-approved','licensed-dataset','synthetic-fixture'" : "'operator-approved','licensed-dataset'"})
    order by s.problem_key,s.created_at desc,s.id desc
  ), permitted as (select * from source where revoked_at is null and processing_allowed
    and (sharing_allowed or source_kind='licensed-dataset')),
  evidence_flags as (
    select v.id,
      (v.status='proof-reviewed' and v.candidate->>'disposition'='complete'
        and not exists(select 1 from reasoning_verification_results e where e.analysis_id=v.id and e.outcome='fail')
        and exists(select 1 from reasoning_verification_results e where e.analysis_id=v.id and e.method='sample' and e.outcome='pass')
        and exists(select 1 from reasoning_verification_results e where e.analysis_id=v.id and e.method='independent-critique' and e.outcome<>'fail')
        and exists(select 1 from reasoning_verification_results e where e.analysis_id=v.id and e.method='human-proof-review' and e.outcome='pass')) as proof_reviewed,
      (exists(select 1 from reasoning_verification_results e where e.analysis_id=v.id and e.method='sample-execution' and e.outcome='pass' and e.evidence->>'analysisHash'=v.candidate_hash)
        and exists(select 1 from reasoning_verification_results e where e.analysis_id=v.id and e.method='differential-execution' and e.outcome='pass' and e.evidence->>'analysisHash'=v.candidate_hash)
        and exists(select 1 from reasoning_verification_results e where e.analysis_id=v.id and e.method='human-training-review' and e.outcome='pass' and e.evidence->>'analysisHash'=v.candidate_hash
          and e.evidence->'concepts'=(select jsonb_agg(jsonb_build_object('concept_id',pc.concept_id,'weight',pc.weight,'facet',rc.facet,'status',rc.status) order by pc.concept_id) from problem_concept_relationships pc join reasoning_concepts rc on rc.id=pc.concept_id where pc.analysis_id=v.id))
        and v.candidate->'uncertainties'='[]'::jsonb
        and exists(select 1 from problem_concept_relationships pc join reasoning_concepts rc on rc.id=pc.concept_id where pc.analysis_id=v.id and rc.status='active' and rc.facet='primary-discovery')
        and not exists(select 1 from problem_concept_relationships pc join reasoning_concepts rc on rc.id=pc.concept_id where pc.analysis_id=v.id and rc.status<>'active')) as training_evidence,
      (v.candidate->>'disposition'='complete' and v.status in ('tested','unreviewed')
        and exists(select 1 from reasoning_verification_results e where e.analysis_id=v.id and e.method='independent-critique' and e.outcome in ('unsupported','inconclusive'))
        and not exists(select 1 from reasoning_verification_results e where e.analysis_id=v.id and e.method='independent-critique' and e.outcome='fail')
        -- Evidence counts only for the problem's current, complete, checker-free test set (review 2026-11-30).
        and exists(select 1 from reasoning_verification_results e where e.analysis_id=v.id and e.method='official-tests' and e.outcome='pass' and e.evidence->>'analysisHash'=v.candidate_hash
          and e.evidence->>'testsHash'=(select ts.tests_hash from problem_test_sets ts join dataset_problems dp on dp.problem_key=ts.problem_key
            where ts.problem_key=v.problem_key and ts.is_current and ts.complete and not dp.checker_required and dp.official_tests_complete and dp.statement_id=v.statement_id))
        and not exists(select 1 from reasoning_verification_results e where e.analysis_id=v.id and e.method='official-tests' and e.outcome<>'pass' and e.evidence->>'analysisHash'=v.candidate_hash
          and (e.evidence ? 'noProgram' or e.evidence->>'testsHash'=(select ts.tests_hash from problem_test_sets ts where ts.problem_key=v.problem_key and ts.is_current)))) as machine_verified,
      (coalesce((select e.method='human-training-review' and e.outcome='pass' and e.evidence->>'analysisHash'=v.candidate_hash
          and e.evidence->'concepts'=(select jsonb_agg(jsonb_build_object('concept_id',pc.concept_id,'weight',pc.weight,'facet',rc.facet,'status',rc.status) order by pc.concept_id) from problem_concept_relationships pc join reasoning_concepts rc on rc.id=pc.concept_id where pc.analysis_id=v.id)
        from reasoning_verification_results e where e.analysis_id=v.id and e.method in ('human-training-review','human-training-reject') order by e.created_at desc,e.id desc limit 1),false)
        and exists(select 1 from problem_concept_relationships pc join reasoning_concepts rc on rc.id=pc.concept_id where pc.analysis_id=v.id and rc.status='active' and rc.facet='primary-discovery')
        and not exists(select 1 from problem_concept_relationships pc join reasoning_concepts rc on rc.id=pc.concept_id where pc.analysis_id=v.id and rc.status<>'active')) as debrief_accepted
    from reasoning_analysis_versions v
  ), current_versions as (
    select v.*, s.source_kind, s.attribution, s.source_ref, s.grant_ref, s.content_hash, j.mode, j.model_id, j.prompt_version,
      (f.proof_reviewed and s.sharing_allowed) as proof_reviewed,
      (s.source_kind='licensed-dataset' and f.machine_verified) as test_verified,
      case when s.source_kind='licensed-dataset' then f.machine_verified and f.debrief_accepted
        else f.proof_reviewed and f.training_evidence and s.sharing_allowed end as training_ready
    from reasoning_analysis_versions v join permitted s on s.id=v.statement_id join analysis_jobs j on j.id=v.job_id
      join evidence_flags f on f.id=v.id
    where ${includeSynthetic ? "(s.source_kind='synthetic-fixture' or j.mode='live')" : "j.mode='live'"}
  )`;
}
