const fs = require('fs');
const { execSync } = require('child_process');

const TOKEN = "REMOVED_SECRET";
const ENV_FILE = ".env.test-deploy-cli";
const ENVIRONMENT = "production";
const TYPE = "config";

if (!fs.existsSync(ENV_FILE)) {
    console.error(`❌ Không tìm thấy file ${ENV_FILE}`);
    process.exit(1);
}

const content = fs.readFileSync(ENV_FILE, 'utf8');
const lines = content.split(/\r?\n/);

for (let line of lines) {
    line = line.trim();
    // Bỏ qua dòng trống hoặc comment
    if (!line || line.startsWith('#')) continue;

    const eqIndex = line.indexOf('=');
    if (eqIndex === -1) continue;

    const name = line.slice(0, eqIndex).trim();
    let value = line.slice(eqIndex + 1).trim();

    // Bỏ dấu ngoặc bao quanh nếu có
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
        value = value.slice(1, -1);
    }

    if (name) {
        console.log(`👉 Đang push biến: ${name} [--type ${TYPE}]`);
        try {
            // Đã thêm cờ --type config
            execSync(`vercel env add "${name}" ${ENVIRONMENT} --type ${TYPE} --token="${TOKEN}" --yes`, {
                input: value,
                stdio: ['pipe', 'inherit', 'inherit']
            });
        } catch (err) {
            console.error(`❌ Lỗi khi thêm biến ${name}`);
        }
    }
}
console.log('✅ Đã import hoàn tất!');