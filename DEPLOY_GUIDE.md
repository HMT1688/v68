# V68 Studio Deployment Guide

이 프로젝트는 **Node.js (Vite + React)** 기반의 웹 애플리케이션입니다.
Python 프로젝트가 아니므로 `requirements.txt` 대신 `package.json`이 의존성을 관리합니다.

## 1. 시스템 요구사항 (Prerequisites)
VM 인스턴스에 다음이 설치되어 있어야 합니다.
- **Node.js**: v18.0.0 이상 (권장 v20 LTS)
- **npm**: (Node.js 설치 시 포함됨)

## 2. 배포 순서 (Deployment Steps)

### 2.1. 프로젝트 업로드
이 폴더 전체를 VM으로 복사하세요.

### 2.2. 의존성 설치
터미널에서 프로젝트 폴더로 이동 후 실행:
```bash
npm install
```

### 2.3. 빌드 (Production Build)
```bash
npm run build
```
성공 시 `dist` 폴더가 생성됩니다.

### 2.4. 실행 (Serve)
빌드된 결과물(`dist`)을 서비스하려면:
```bash
# 옵션 A: Vite Preview (간단 테스트용)
npm run preview -- --host 0.0.0.0 --port 8080

# 옵션 B: 정적 서버 (권장)
npx serve -s dist -l 8080
```

---

## 3. 사용된 라이브러리 목록 (Dependencies)

### 핵심 라이브러리 (Dependencies)
| 패키지명 | 용도 | 버전 |
|---|---|---|
| `react` | UI 라이브러리 | ^19.2.4 |
| `react-dom` | React DOM 렌더러 | ^19.2.4 |
| `@google/generative-ai` | Google Gemini AI 연동 | ^0.24.1 |

### 개발 및 빌드 도구 (DevDependencies)
| 패키지명 | 용도 |
|---|---|
| `vite` | 번들러 및 빌드 도구 |
| `typescript` | 타입스크립트 |
| `tailwindcss` | CSS 스타일링 |
| `postcss` / `autoprefixer` | CSS 후처리 |
| `google-auth-library` | Google 인증 (개발용) |
| `@vitejs/plugin-react` | Vite React 플러그인 |

> **Note**: `requirements.txt` (Python) 파일은 필요하지 않습니다. 위 라이브러리들은 `npm install` 명령어로 자동 설치됩니다.
