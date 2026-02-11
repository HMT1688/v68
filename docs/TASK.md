V68 SaaS-Grade 튠 작업 체크리스트 v6 (체크 포함 · 4단계 소스팩 반영)

마지막 업데이트: 2026-02-06 (KST)  
원칙: RAW 불변 / 제품변형 기본OFF / 텍스트=레이어 / Layer-first / EDIT=EXPORT / Proof=검증데이터만

## 파이프라인 한눈에 보기 (요약)
임포트(무작위/외국어/텍스트 포함) → 센싱/OCR → 랭킹/재사용 → 누끼/클린업(즉시 루프) → E-early(자동 게이트) → 기획(Planner) → 생성/배치(Layer-first) → 타이포 → QA → 출력  
↺ 후랭킹: 클린업 결과 → 랭킹 재선정  
↺ 재사용: QA 실패 → 랭킹/대체전략 복귀  
↺ E-user(사람 검증): **고위험 케이스**에만 팝업

---

## 실행 순서(최적화 버전)
P0 → A → B → C → D(즉시 루프 포함) → E-early(자동 게이트) → F → G → H → I → J → K  
※ E-user(사람 검증): 고위험 조건일 때만  
※ L(템플릿 학습): 병행 트랙(오늘 필수 아님)  
※ M(모델 라우팅): 전역 정책(각 단계 내부 호출)

---

## 0. “절대 망가지면 안 되는” 품질 기준(고정 룰)
- [x] P0-1 빈 섹션/빈 슬롯 출력 금지(최소 대체 콘텐츠로 채움)
- [x] P0-2 동일 이미지 연속 사용 금지 + 전체 중복 상한(기본 2회)
- [x] P0-3 텍스트는 기본 레이어 유지(flatten은 export 옵션 + 승인)
- [x] P0-4 EDIT 화면 = EXPORT 결과(픽셀 일치)
- [x] P0-5 Proof(검증근거) 없는 “수치/인증”은 생성 금지(Trust로 대체)
- [x] P0-6 Planner JSON schema validation 실패 시 파이프라인 즉시 중단
- [x] P0-7 Export는 layers 기반 렌더만 허용(imageUrl 베이스 출력 금지)
- [x] P0-8 CleanCut 품질 미달 시 즉시 재시도/후보 교체(그냥 진행 금지)

## A. 임포트(원본 풀)
- [x] A-1 업로드 파일 수/형식 검증(JPG/PNG/ZIP, 1장 이상)
- [x] A-2 손상 파일 탐지(열기 실패) → 사용자용 메시지 분기
- [x] A-3 RAW 불변 저장(원본 덮어쓰기 금지) + 해시 생성
- [x] A-4 run_id 발급 + raw_manifest.json(목록/해상도/용량/해시)
- [x] A-5 “텍스트-only/외국어/워터마크” 포함 이미지도 차단 없이 수집
- [x] A-6 레퍼런스 ZIP 업로드/해제 지원(학습용 raw_refs 적재) // raw_refs 저장 + ZIP 이미지 샘플(최대 12장) 해제 저장(raw_refs_unzipped_{runId})

## B. 센싱/OCR(쓸 수 있는가 구조화)
- [x] B-1 textBoxes(bbox) 추출 + 좌표계 표준화(px 기준)
- [x] B-2 언어 감지(lang) + hasNonKoreanText 산출
- [x] B-3 텍스트 면적비(text_area_ratio) + hasLargeOverlay 산출
- [x] B-4 viewType(제품/라이프/디테일/인포) + confidence 기록
- [x] B-5 잘림 감지(isCutoff: bbox 경계 접촉) 플래그
- [x] B-6 usabilityScore(오염/잘림/블러/해상도) 산출
- [x] B-7 sensing_report.json(추천 용도/주의 플래그) 출력
- [x] B-8 Flash→Pro 캐스케이드 승격(고위험만 재검사)

## C. 랭킹/재사용(반복/중복 차단)
- [x] C-1 pickTopK 로그(점수/페널티/선정 이유) 저장
  - [x] C-2 중복 규칙 하드 적용: 연속 금지
  - [x] C-3 전체 중복 상한(기본 2회) + near-duplicate 억제
  - [x] C-4 다양성 목표(가능 시 라이프≥1/제품≥1/디테일≥1)
  - [x] C-5 후보 부족 감지(shortageFlags) → 대체전략 라우팅
- [x] C-6 클린업 후 재랭킹(품질 개선 컷 가중치↑) 루프 확인

## D. 누끼/클린업(제품 소스팩 완성)
목적: 합성 핵심인 product_cut + 배치 재현성 메타를 여기서 최대한 완성

### D0. 공통 하드 룰(제품 변형 방지)
- [x] D0-1 아웃페인팅은 기본 “배경/캔버스 확장” 용도 (pipeline outpaint는 원본 반환)
- [x] D0-2 제품 형상 복원(그려서 메우기) 기본 OFF (regenerate_product 차단)
- [x] D0-3 제품 복원 실행 조건: approvalFlag=true + 사용자 검증 PASS (runner 기본 OFF)

### D1. 클린컷 생성(product_cut)
- [x] D1-1 SAM2 vs rembg 선택 로직(피사체 크기/복잡도)
- [x] D1-2 품질 스코어 기록(헤일로/누락/구멍/엣지)
- [x] D1-3 **즉시 실패 루프**: threshold 미만 → SAM2↔rembg 1회 재시도
- [x] D1-4 재시도 실패 시 후보 교체(C로 복귀) + 대체전략 플래그 ON
- [x] D1-5 CleanCut 산출: {rgbaPng, mask, bbox, anchor} 저장 (mask는 null, bbox/anchor/scale 메타 저장)
- [x] D1-6 캐시 키=원본 해시(다른 상품 마스크 섞임 방지)

### D2. 좌표/수치화(배치 재현성)
- [x] D2-1 safe_margin(예: 6~10%) 산출
- [x] D2-2 canonical_anchor(중심/바닥/좌측 등) 확정
- [x] D2-3 canonical_scale(캔버스 대비 제품 높이 비율) 산출

### D3. 디테일 컷 후보 자동 생성(detail crops)
- [x] D3-1 bbox 기반 crop 프리셋 2~4개 생성
- [x] D3-2 detail_crop_candidates[](bbox/zoom 레벨) 저장

### D4. 합성 퀄 보조 레이어(옵션)
- [x] D4-1 shadow_layer 생성(뜬 느낌 제거)
- [x] D4-2 outline_layer 옵션(엣지 안정화)

### D5. 제품 소스팩 저장(AssetPool)
- [x] D5-1 ProductSourcePack 저장  
  (cleanCut + safe_margin + canonical_scale + detail_crops + shadow/outline)
- [x] D5-2 소스팩 미리보기(원본 대비 오버레이) 자동 생성 (preview 리스트 저장)

## E. 사용자 검증 게이트(제품 일치) — 2단 옵션 게이트
### E-early(자동 게이트)
- [x] E-early-1 원본 vs 클린컷 유사도 체크(다운샘플 비교)
- [x] E-early-2 마스크 면적비/이상치 감지(너무 작거나 큼)
- [x] E-early-3 로고/색상 히스토그램 큰 변화 감지(색상 차이)
- [x] E-early-4 FAIL 시 즉시 C로 복귀(사용자 확인 없이)

### E-user(사람 게이트: 고위험 케이스만)
- [x] E-user-1 고위험 조건: 유사도 낮음 / approvalFlag ON / 히어로 채택 / QA 반복 FAIL (approvalFlag/QA 반복 FAIL 연동 완료)
- [x] E-user-2 사용자 확인 UI: “맞음/아님” (VerificationModal: 승인/Reject 버튼 + 후보 교체 루프)
- [x] E-user-3 하드 룰: 색상/형태/로고 1개라도 불일치면 FAIL (유사도/색상 차이 기반 강제 reject)
- [x] E-user-4 FAIL 시 복귀 경로: C(대체 후보) → D(재클린업) (reject 시 후보 교체 자동 진행)

## F. 기획(Planner: JSON 명령서)
- [x] F-1 섹션 타입 강제(HERO/FEATURE/DETAIL/TRUST/SPEC/WARNING/INFO)
- [x] F-2 템플릿 선택(template_id) + 슬롯(required/optional) 명시
- [x] F-3 sourceAssetIndices 필수(없으면 대체전략 명시)
- [x] F-4 crop/anchor/scale 지시(=D 단계 산출값 참조)
- [x] F-5 Proof(verified) vs Trust(soft) 정책 적용(환각 방지)
- [x] F-6 best-of 계획(섹션별 2~3안) 포함
- [x] F-7 Planner JSON 스키마 고정 + validation(누락 시 FAIL)

## G. 생성/배치(Executor: Layer-first)
- [x] G-1 레이어 스택 생성: bg / product_cut / support / text
- [x] G-2 텍스트는 Konva Text 레이어(기본), flatten은 기본 OFF
- [x] G-3 템플릿 슬롯 검증(required 미충족 시 경고)
- [x] G-4 슬롯 부족 시 대체 템플릿 자동 선택(오류 금지)
- [x] G-5 Graceful Degradation: 타이포/아이콘/표로 최소 완성
- [x] G-6 EDIT/EXPORT 렌더 파이프라인 단일화(픽셀 일치 하드)

## H. 타이포(가독성 고정)
- [x] H-1 최소 폰트 px/행간/자간/줄수 규칙 적용
- [x] H-2 WARNING/INFO 텍스트-only 템플릿 우선
- [x] H-3 대비/블러/잘림 자동 점검(사전 QA 신호)

## I. QA(섹션 단위 재생성 루프)
- [x] I-1 QUALITY_MIN_SCORE(섹션/전체) 적용 (섹션별 저점 재시도)
- [x] I-2 빈칸/빈 슬롯 출력 금지(대체 콘텐츠 채움)
- [x] I-3 중복/near-dup 재검사(연속/전체)
- [x] I-4 텍스트 오염(OCR) 재검사
- [x] I-5 FAIL 섹션만 재생성(대체 후보/템플릿/배치) // 1회 재생성(라이프컷 우선)
- [x] I-6 best-of 랭킹으로 1안 채택(편차 축소) // HERO 라이프컷 best-of 적용
- [x] I-7 qa_report.json(reason codes, rerun targets) 저장

## J. 출력(Export)
- [x] J-1 PNG(섹션/전체) 출력 (localStorage export 저장)
- [x] J-2 PSD 레이어 유지 출력(bg/product/support/text) (generatePsdFromProject 적용)
- [x] J-3 EDIT=EXPORT 픽셀 일치 회귀 테스트(샘플 3종) // runExportConsistencyCheck: 섹션 3개 diff+baseline(localStorage) 자동 수행 (완전 CI 픽셀 비교는 V2로)
- [x] J-4 final_report.json 저장(사용 자산/템플릿/점수/원인)

## K. 저장/복구/버전(유실 0%)
- [x] K-1 프로젝트 JSON 자동 스냅샷(IndexedDB, 편집 이벤트 트리거) // plan 변경 시 debounce 저장
- [x] K-2 Import/Export 완전 복구(JSON) + 스키마 마이그레이션 (localStorage export fallback)
- [x] K-3 버전 히스토리 10개(시간/메모/썸네일) (localStorage history 저장)
- [x] K-4 크래시 복구 모달(마지막 저장 시점/복구/폐기) (last_project_snapshot 복구 UI)

## L. 템플릿 학습(templates 폴더 누적) — 병행 트랙
- [x] L-1 templates/runtime / templates/learning / registry.json 구조 고정
- [x] L-2 레퍼런스 ZIP → learning/raw_refs/<ref_id> 적재
- [x] L-3 섹션 자동 분할 + 정규화(750/1000) (tools/template_slice.ps1 · v1=고정 청크 분할)
- [x] L-4 레이아웃 특징 추출(초안) (tools/template_learn_v1.ps1 · meanLuma/edgeDensity/aHash)
- [x] L-5 12클래스 매핑 + 클러스터링(v1) (aHash + hamming ≤ 10, Top12)
- [x] L-6 템플릿 DSL 생성(v1 placeholder) → runtime 등록 (templates/runtime/auto_w{750,1000} + registry.json)
- [x] L-7 “레퍼런스 유사도 재현” 회귀(프록시) 점수화 (min aHash hamming 기반 avgSimilarity 리포트)

## M. 모델 라우팅(최고 vs 타협, 비용/속도 게이트)
- [x] M-1 TASK_TYPE 분기 정의(CUTOUT/INPAINT/HERO_GEN/EDIT_VARIANT/UPSCALE)
- [x] M-2 기본 모델 맵 고정 + 폴백 경로 명시 (MODEL_ROUTING_POLICY)
- [x] M-3 Premium 승격 조건 정의(forcePremium + usage cap)
- [x] M-4 세션당 Premium 호출 상한/타임아웃/재시도 제한 (policy constants)
- [x] M-5 Premium 실패 시 템플릿 대체 우선 + Fast 폴백 (Premium 실패 시 base 모델로 폴백 적용)
- [x] M-6 CutType 라우팅(기본 매핑) 고정
- [x] M-7 Low confidence 보수 라우팅(conf < 0.70)
- [x] M-8 제품영역 워터마크 감지 시 후보교체 → 승인 → inpaint(범위 제한)
- [x] M-9 저해상도/잘림은 대체 템플릿으로 전환
- [x] M-10 Nano Banana는 배경 변주용으로만 허용

### M-x Flash → Pro 승격 조건표 (고정)
- [x] M-x-1 기본: Sensing/OCR = Flash
- [x] M-x-2 승격: confidence < 0.70 → 해당 이미지 Pro로 재검사
- [x] M-x-3 승격: text_area_ratio ∈ [0.0025, 0.0080) → Pro로 재검사
- [x] M-x-4 승격: lang == unknown || lang == mixed → Pro로 재검사
- [x] M-x-5 승격: isCutoff == true AND (heroCandidate 또는 detailCandidate) → Pro로 재검사
- [x] M-x-6 승격: QA에서 reason == TEXT_CONTAMINATION 1회라도 발생 → 관련 원본만 Pro로 재검사

### M-y Pro 재검사 결과 반영 규칙 (고정)
- [x] M-y-1 기본: Flash 결과는 sensing_flash로 보관, Pro 재검사 결과는 sensing_pro로 분리 저장
- [x] M-y-2 병합: viewType/confidence/lang/textBoxes/text_area_ratio/isCutoff/usabilityScore는 Pro 값을 우선 적용
- [x] M-y-3 안전: Pro 실패/타임아웃이면 Flash 결과로 롤백(파이프라인 중단 금지)
- [x] M-y-4 로그: 승격 트리거 + 변경된 필드(diff) 1줄 로그 저장
- [x] M-y-5 캐시: 동일 원본 해시 + 동일 모델(Pro) 재검사는 캐시 재사용(중복 호출 금지)

## Next Steps: GST Codification (2026-02-10)
**목표**: GST(Gold Standard Test)로 검증된 규칙을 제품 코드에 영구 정착시키고, 회귀 테스트로 확립.

### 1. 테스트용 폴리필 제거 & Node-safe 전환
- [x] `tools/run-gst.cjs`의 `localStorage`/`window` 폴리필 제거.
- [x] `src/services/core/geminiClient.ts`: `process.env` 우선 확인 로직 추가 (Node 환경 지원).
- [x] `src/services/core/falClient.ts`: `process.env` 우선 확인 로직 추가 (Node 환경 지원).
- [x] `process.env.VITE_*` 의존성 제거 및 표준 `FAL_KEY`, `GOOGLE_API_KEY` 환경변수 지원.

### 2. GST 회귀 테스트(Regression Test) 확립
- [ ] `runs/gst/gst_step2_report.json`을 **Golden Baseline**으로 고정.
- [ ] CI/CD 파이프라인(또는 pre-commit)에 `npm run test:gst` 추가.
- [ ] 테스트 성공 조건 코드화:
    - [ ] `Fail-A (No Master)` == 0
    - [ ] `422 Errors` == 0
    - [ ] `Fail-B (Hand/No Product)` <= 1 (허용 오차 1개)
- [x] Modal Image Source Fix
    - [x] sourcePreviewUrl implementation in `step2_sensing.ts`
    - [x] ProductAnalysisModal.tsx thumbnail priority update
    - [x] sourceIndex invariant rule enforcement
    - [x] FAL upload caching & deduplication
    - [x] Type safety (0 as any) in `step2_sensing.ts`
- [x] Gemini & FAL Optimization
    - [x] Global Gemini Language Enforcement (Korean)
    - [x] FAL Polling Backoff (1.2s -> 15s Cap + IN_QUEUE Slowing)
    - [x] Global Submission Deduplication (Job Identity Guard)
    - [x] Image Size Stabilization (Strict Mapping & 422 Guard)
    - [x] FAL Upload Deduplication (Caching & In-Flight Guard)
    - [x] Step 9 Export Toggle 활성화 (Default ON for test)
    - [x] Update `V68_MASTER.md`
- [x] Step 11: GCS Local Proxy Server (Port 8888)
    - [x] Implement `tools/gcs-server.ts`
    - [x] Configure `v68v2` bucket and service account
    - [x] Verify base64 upload and signed URL generation
- [x] Step 12: Migrate to GCS Upload Proxy
    - [x] Create `src/services/core/gcsClient.ts`
    - [x] Replace `uploadBase64ToFal` in `step2_sensing.ts`
    - [x] Verify signedUrl usage in UI (By code review and logic flow)
- [x] Step 13: Vite Proxy Migration (/api/gcs)
    - [x] Change `gcsClient.ts` to use relative path `/api/...`
    - [x] Verify `vite.config.ts` proxy mapping
- [x] Step 14: GCS Server Validation Guard
    - [x] Add 32-byte minimum buffer check
    - [x] Strict SHA1 hashing (sha1(buf))
- [x] Step 15: FAL Submission Stability (JobKey Stabilization)
    - [x] Implement `makeStableJobKey` in `falClient.ts`
    - [x] Strip query strings from keys
    - [x] Sort object keys for repeatable JSON identity
- [x] Step 16: FAL Debug Instrumentation
    - [x] Add `FAL_DEBUG` global tracker
    - [x] Log `SUBMIT` vs `DEDUP_HIT` events
- [x] Step 17: Project Script Optimization (Concurrent Dev)
    - [x] Update `package.json` scripts (gcs, dev:web, dev)
    - [x] Integrate `concurrently` for unified startup
- [x] Step 18: Submission Race Mitigation (Atomic registration)
    - [x] Refactor `subscribeFal` to SET map before first `await`
    - [x] Prevent multiple submits for concurrent identical jobs
- [x] Step 19: Polling Strategy Optimization (Exponential Backoff)
    - [x] Implement 1.6x backoff (500ms to 8s)
    - [x] Add ±20% jitter to prevent thundering herd
- [x] Step 20: Polling Loop Race Mitigation (Atomic registration)
    - [x] Refactor `runManualPolling` to SET map before first `await`
    - [x] Ensure only one polling loop per `requestId`
- [x] Step 21: Polling Rate Limiting (QPS Shaping)
    - [x] Wrap `fetchStatusOnce` with `executeWithRateLimit`
    - [x] Pass `tier` to `runManualPolling` for global limit sharing
- [x] Step 22: FAL QPS Metrics Implementation
    - [x] Add `__FAL_METRICS` global tracker
    - [x] Log `[FAL][QPS]` status calls per second
- [x] Step 23: Proxy Server Migration (FAL + Gemini)
    - [x] Add proxy API routes to `gcs-server.ts`
    - [x] Refactor `falClient.ts` to use server proxy
    - [x] Refactor `geminiClient.ts` to use server proxy
- [x] Step 24: FAL Polling Frequency Optimization
    - [x] Increase FAL Pro QPS (2 -> 4)
    - [x] Reduce Polling MAX_DELAY (8s -> 4s)
- [x] Step 25: AuthGate Proxy Optimization (FAL Health Check)
    - [x] Add `/api/fal/health` to `gcs-server.ts`
    - [x] Refactor `authService.ts` to use server health check
- [ ] Next Steps...

### 3. 규칙 영구 코드화 (Sanity Check)
- [ ] `step2_sensing.ts`:
    - [x] Mannequin/Dummy != Person 규칙 프롬프트 확인.
    - [x] `sanitizeProductBBox` 로직 활성화 확인.
    - [x] SAM2 Priority `box_prompts` 스키마 고정 확인.
    - [x] `temperature: 0` 설정 확인.

### 4. 추가 요청: Hand Punch-out (Step 1)
- [x] `step2_sensing.ts`: `runCleanCut`에 `handBox` 옵션 추가 & `punchOutHandFromCutout` 구현.
- [x] `analyzeSensing`: `handBBox`를 `runCleanCut`에 전달하도록 수정.

### 5. 추가 요청: Browser Safety (Step 1)
- [x] `step2_sensing.ts`에서 top-level `sharp` import 제거.
- [x] `punchOutHandFromCutout`: Browser(Canvas) vs Node(Sharp) 분기 처리 구현.
    - [x] `new Function`으로 sharp import 동적 로드 (Vite 번들링 완전 차단).
- [x] `utils/imageNode.ts`, `utils/gridCrop.ts` 리팩토링:
    - [x] top-level `sharp` import 제거.
    - [x] Browser(Canvas) / Node(Sharp) 이중 구현.
    - [x] `whitePreviewFromImageUrl`: Browser에서 `fetch(cors)` → `Blob` → `Bitmap` 방식으로 Tainted Canvas 방지.

### 6. Pipeline Stability & Optimization
- [x] `usePipeline.ts`: `inFlightRef` 가드를 추가하여 중복 파이프라인(Sensing/MasterLock) 실행 방지.
- [x] `falClient.ts`: `subscribeFal` 내 `fal.subscribe` 대신 **Manual Polling** 구현하여 `safeParseJson` 적용 (JSON 파싱 에러 방어).
- [x] `falClient.ts`: `status` 폴링 Fetch에 `Authorization: Key` 헤더 추가 (401 방지).
- [x] **Cost Optimization**:
    - [x] `subscribeFal`: `logs` 기본값 `false`로 변경 (불필요한 로그 폴링 제거).
    - [x] `manualPolling`: 폴링 간격을 1000ms~1500ms로 증량 (요청 수 감소).

### 7. UI/UX Simplification (MVP)
- [x] **Dark Mode (Black Tone)**: 전체 앱 테마를 블랙 톤으로 통일.
- [x] **Simplify Layout**: 불필요한 버튼/사이드바 제거, 로그인 창/블러 & 핵심 액션(Generate)만 강조.
- [x] **Resource Optimization**: 불필요한 리소스 점유 요소(IconRail, ModeSwitcher, StatusIsland, LoginModal 등) 제거 (단, 수동 로그인은 LoginModal로 복구).
- [x] **Modal Image Source Fix**: "이 제품이 맞습니까?" 모달에서 누끼가 아닌 원본 이미지를 보여주도록 수정.
