# 📄 V68 SOTA 모델 기술 스펙 (API Schemas)

본 문서는 Fal.ai의 최신 SOTA 모델들을 V68 하이브리드 파이프라인에 한치의 오차 없이 이식하기 위한 기술 정의서입니다. 모든 호출은 아래 정의된 스키마를 엄격히 준수해야 합니다.

---

## 1. ✂️ Asset Extraction (배경 제거)
- **Model ID**: `fal-ai/ben/v2/image`
- **역할**: 제품의 정밀 컷아웃 및 마스터 에셋 생성 (Boundary-aware 기술 적용)

### [Input Schema]
```json
{
  "image_url": "string",       // (필수) 원본 이미지 URL (GCS SignedURL 권장)
  "background_color": "string" // (선택) 기본값: "transparent" (RGBA)
}
```

### [Output Schema]
```json
{
  "image": {
    "url": "string",
    "width": number,
    "height": number,
    "content_type": "image/png"
  }
}
```

---

## 2. 🪄 Salvation & Edit (객체 수정 및 인페인팅)
- **Model ID**: `fal-ai/flux-2-pro/edit`
- **역할**: Nano-banana를 대체하는 지능형 수정. 지운 영역을 주변 문맥에 맞춰 실사급으로 복원.

### [Input Schema]
```json
{
  "image_urls": ["string"],    // (필수) 배열 형태. [원본, (필요시 레퍼런스)]
  "prompt": "string",          // (필수) 수정/복원 지시문 (예: "remove text and restore texture")
  "image_size": "string",      // (선택) "square", "landscape_4_3" 등
  "num_inference_steps": 50,   // (선택) 정밀 보정을 위해 50 권장
  "guidance_scale": 7.5,       // (선택) 프롬프트 충실도
  "enable_safety_checker": false
}
```

### [Output Schema]
```json
{
  "images": [
    {
      "url": "string",
      "width": number,
      "height": number
    }
  ]
}
```

---

## 3. 📸 Final Production (상세페이지 화보 생성)
- **Model ID**: `fal-ai/flux-2-pro`
- **역할**: 4MP 초고해상도 지원. 실제 스튜디오 촬영 본과 구분이 불가능한 수준의 비주얼 생성.

### [Input Schema]
```json
{
  "prompt": "string",          // (필수) "Product photography of..."로 시작하는 고품질 프롬프트
  "image_size": "string",      // (선택) "landscape_4_3", "square_hd" 등 또는 { "width": 2048, "height": 1536 }
  "num_inference_steps": 28,   // (선택) 28-35 권장
  "guidance_scale": 3.5,       // (선택) Flux 2 Pro 최적값 3.5
  "output_format": "jpeg",     // (선택) "jpeg" 또는 "png"
  "enable_safety_checker": false
}
```

### [Output Schema]
```json
{
  "images": [
    {
      "url": "string",
      "width": number,
      "height": number
    }
  ],
  "timings": { "inference": number },
  "seed": number
}
```

---

## 💡 구현 시 주의사항 (Implementation Rules)

1. **`image_urls` 배열 처리**: 
   `flux-2-pro/edit` 모델은 입력값이 단일 문자열이 아닌 **문자열 배열(`string[]`)**입니다. 기존 `apiService.ts` 호출 로직에서 이 부분을 반드시 확인하십시오.

2. **Flux 2 Pro의 해상도**:
   최종 생성 단계(`Step 8`)에서 `image_size`를 `landscape_4_3` 이상으로 설정하여 4MP 급의 프리미엄 화질을 확보해야 합니다.

3. **GCS 미러링 의존성**:
   Fal.ai 모델은 외부 이미지 접근 시 Signed URL이나 GCS Public URL을 필요로 합니다. `tools/gcs-server.ts`의 미러링 엔드포인트를 거친 URL을 전송하십시오.

*(기록: 2026-02-12 00:05 KST - V68 AI Engineering Team)*
