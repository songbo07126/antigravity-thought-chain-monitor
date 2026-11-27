'use strict';

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const PLUGIN_ID = 'thought-chain-monitor';
const SIDECAR_KEY = `${PLUGIN_ID}/monitor`;

const homeDir = process.env.TEST_HOME_OVERRIDE || os.homedir();
const configDir = path.join(homeDir, '.gemini', 'config');
const pluginsDir = path.join(configDir, 'plugins');
const targetDir = path.join(pluginsDir, PLUGIN_ID);
const configJsonPath = path.join(configDir, 'config.json');
const srcDir = path.join(__dirname, PLUGIN_ID);

function readJsonSafe(filePath) {
  if (!fs.existsSync(filePath)) return {};
  const raw = fs.readFileSync(filePath, 'utf8').replace(/^\uFEFF/, '').trim();
  if (!raw) return {};
  return JSON.parse(raw);
}

function uninstall() {
  console.log('========================================================');
  console.log('  正在卸载「思考链实时监控」原生插件...');
  console.log('========================================================');
  if (fs.existsSync(targetDir)) {
    fs.rmSync(targetDir, { recursive: true, force: true });
    console.log('[1/2] 已删除插件目录:', targetDir);
  } else {
    console.log('[1/2] 插件目录不存在，跳过。');
  }
  try {
    const cfg = readJsonSafe(configJsonPath);
    if (cfg.sidecars && Object.prototype.hasOwnProperty.call(cfg.sidecars, SIDECAR_KEY)) {
      delete cfg.sidecars[SIDECAR_KEY];
      fs.writeFileSync(configJsonPath, JSON.stringify(cfg, null, 2) + '\n', 'utf8');
      console.log('[2/2] 已从 config.json 移除启用配置。');
    } else {
      console.log('[2/2] config.json 中无残留配置。');
    }
  } catch (err) {
    console.warn('[提示] 清理 config.json 时出现警告:', err.message);
  }
  console.log('\n卸载完成！重启 Antigravity App 后生效。');
}

function install() {
  console.log('========================================================');
  console.log('  正在安装「思考链实时监控」Antigravity 原生侧边栏插件');
  console.log('========================================================\n');

  if (!fs.existsSync(path.join(srcDir, 'plugin.json'))) {
    console.error('[错误] 未找到 thought-chain-monitor\\plugin.json');
    console.error('请确认已将压缩包完整解压后再双击运行，不要在压缩包预览窗口里直接双击！');
    process.exit(1);
  }

  fs.mkdirSync(pluginsDir, { recursive: true });
  if (fs.existsSync(targetDir)) {
    fs.rmSync(targetDir, { recursive: true, force: true });
  }
  fs.cpSync(srcDir, targetDir, { recursive: true, force: true });
  console.log('[1/3] 已复制插件文件到:');
  console.log('     ', targetDir);

  let cfg = {};
  try {
    cfg = readJsonSafe(configJsonPath);
  } catch (err) {
    const backupPath = configJsonPath + '.bak.' + Date.now();
    fs.copyFileSync(configJsonPath, backupPath);
    console.warn('[提示] 原 config.json 解析失败，已备份到:', backupPath);
    cfg = {};
  }
  if (!cfg.sidecars || typeof cfg.sidecars !== 'object') {
    cfg.sidecars = {};
  }
  cfg.sidecars[SIDECAR_KEY] = { enabled: true };
  fs.mkdirSync(configDir, { recursive: true });
  fs.writeFileSync(configJsonPath, JSON.stringify(cfg, null, 2) + '\n', 'utf8');
  console.log('[2/3] 已在 config.json 中启用 sidecar:', SIDECAR_KEY);

  const requiredFiles = [
    'plugin.json',
    'sidecars/monitor/sidecar.json',
    'sidecars/monitor/main.mjs',
    'sidecars/monitor/index.html',
    'skills/thought-monitor/SKILL.md',
  ];
  const missing = requiredFiles.filter((f) => !fs.existsSync(path.join(targetDir, f)));
  if (missing.length > 0) {
    console.error('[错误] 校验失败，缺少文件:', missing.join(', '));
    process.exit(1);
  }
  console.log('[3/3] 完整性自检通过 (5/5 文件已就绪)！\n');
  console.log('========================================================');
  console.log('  安装成功！接下来只需 2 步：');
  console.log('  1. 完全退出并重新打开 Antigravity App');
  console.log('  2. 在任意对话右上角点「⋮」->「扩展 / Extensions」->「思考链实时监控」');
  console.log('     或在对话里直接输入 /thought-monitor 唤出侧边栏！');
  console.log('========================================================');
}

if (process.argv.includes('--uninstall')) {
  uninstall();
} else {
  install();
}
