const fs = require('fs');
const { execSync } = require('child_process');

const KEY_FILE = process.env.GOOGLE_APPLICATION_CREDENTIALS || 'C:\\Users\\PC\\Downloads\\v68 v.20\\hmt-main-server-08d41c20fdc0.json';
const ENV_FILE = '.env.local';

async function setup() {
    try {
        console.log('[1/2] Vertex AI 인증 정보 확인 중...');
        
        if (!fs.existsSync(KEY_FILE)) {
            console.log('(!) 인증 키 파일이 없습니다. 기존 설정을 유지합니다.');
            return;
        }

        // 1. 프로젝트 ID 추출
        const keyData = JSON.parse(fs.readFileSync(KEY_FILE, 'utf8'));
        const projectId = keyData.project_id;

        // 2. 액세스 토큰 가져오기 (gcloud)
        console.log('[2/2] Google Cloud 토큰 갱신 중...');
        execSync(`gcloud auth activate-service-account --key-file=${KEY_FILE} --quiet`, { stdio: 'inherit' });
        const token = execSync('gcloud auth print-access-token --quiet').toString().trim();

        // 3. .env.local 읽기 및 업데이트
        let envContent = '';
        if (fs.existsSync(ENV_FILE)) {
            envContent = fs.readFileSync(ENV_FILE, 'utf8');
        }

        // 기존 라인들 중 Vertex 관련만 필터링하고 나머지는 유지
        const otherLines = envContent.split('\n').filter(line => {
            const trimmed = line.trim();
            return trimmed !== '' && !trimmed.startsWith('VITE_VERTEX_');
        });

        const newLines = [
            ...otherLines,
            `VITE_VERTEX_PROJECT_ID=${projectId}`,
            `VITE_VERTEX_ACCESS_TOKEN=${token}`
        ];

        fs.writeFileSync(ENV_FILE, newLines.join('\n'));
        console.log('>>> [성공] .env.local 파일이 업데이트되었습니다.');
        console.log('>>> 현재 보존된 키들:', otherLines.map(l => l.split('=')[0]).join(', '));

    } catch (err) {
        console.error('!!! [오류] 인증 갱신 실패:', err.message);
    }
}

setup();
