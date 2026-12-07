import test from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const exec = promisify(execFile);
const repo = fileURLToPath(new URL('../', import.meta.url));
const windows = { skip: process.platform !== 'win32' };

async function runBuildSceneProps(t, projectObj, hideHud = true) {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'agy scene 空格 '));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const pjPath = path.join(dir, 'project.json');
  await writeFile(pjPath, JSON.stringify(projectObj), 'utf8');
  const ps = path.join(process.env.SystemRoot, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
  const script = [
    "$ErrorActionPreference = 'Stop'",
    '. (Join-Path $env:AGY_REPO "lib\\scene-props.ps1")',
    `$res = Build-SceneAutoProperties -ProjectJsonPath $env:AGY_PJ -HideHudWidgets $${hideHud}`,
    'ConvertTo-Json -InputObject $res -Compress',
  ].join('\n');
  const { stdout } = await exec(
    ps,
    ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', Buffer.from(script, 'utf16le').toString('base64')],
    { windowsHide: true, env: { ...process.env, AGY_REPO: repo, AGY_PJ: pjPath } }
  );
  return JSON.parse(stdout.trim());
}

test('CleanHud zeroes HUD opacity sliders and suppresses HUD toggles/combos without breaking scene animations', windows, async t => {
  const props = await runBuildSceneProps(t, {
    type: 'Scene',
    general: {
      properties: {
        clockopacity: { type: 'slider', min: 0, max: 1, value: 0.7, order: 120, text: '📅 Date & Time' },
        newproperty3: { type: 'slider', min: 0, max: 1, value: 1, order: 121, text: '时间透明度' },
        newproperty22: { type: 'slider', min: 0, max: 1, value: 0.6, order: 122, text: '星期透明度Transparency' },
        audioopacity: { type: 'slider', min: 0, max: 1, value: 0.5, order: 123, text: '不透明度' },
        bluropacity: { type: 'slider', min: 0, max: 1, value: 0.7, order: 124, text: 'Blur (Opacity)' },
        newproperty: { type: 'bool', value: true, order: 125, text: '时间' },
        timeswitch: { type: 'bool', value: true, order: 126, text: '时间开关' },
        calendar: { type: 'bool', value: true, order: 127, text: 'Calendar' },
        visualizedaudio: { type: 'bool', value: true, order: 128, text: '可视化音频开关 | Visualized audio' },
        mousetrail: { type: 'bool', value: true, order: 129, text: 'Mouse Trail' },
        clouds: { type: 'bool', value: true, order: 130, text: 'Clouds' },
        timeparallax: { type: 'bool', value: true, order: 131, text: '时间视差' },
        day_night_settings: {
          type: 'combo', value: '1', order: 132, text: 'Time Of Day',
          options: [{ label: 'Off', value: '0' }, { label: 'Day', value: '1' }],
        },
        week1: {
          type: 'combo', value: '2', order: 133, text: '🔘星期组件 Week component',
          options: [{ label: '关闭 Close', value: '0' }, { label: '竖组件 Vertical', value: '2' }],
        },
        timecombo: {
          type: 'combo', value: '0', order: 134, text: '🔘时间显示Time component display',
          options: [{ label: '显示 Display', value: '0' }, { label: '隐藏 Close', value: '1' }],
        },
        clockstyle: {
          type: 'combo', value: '1', order: 135, text: 'BG Clock Style',
          options: [{ label: 'Default', value: '1' }, { label: 'No Image', value: '2' }, { label: 'Hidden', value: '3' }],
        },
        clocktype: {
          type: 'combo', value: '2', order: 136, text: '🕑Clock type',
          options: [{ label: 'Top right', value: '1' }, { label: 'No clock', value: '4' }],
        },
        newproperty19: { type: 'bool', value: true, order: 137, text: 'ui_editor_preset_clock_title' },
        newproperty21: { type: 'bool', value: true, order: 138, text: 'ui_editor_properties_date' },
        day: { type: 'bool', value: true, order: 139, text: '<hr><b>Day</b><hr>' },
        birds: { type: 'bool', value: true, order: 140, text: 'Birds (Day & Sunset)' },
        brhidemarketingwords: { type: 'bool', value: false, order: 141, text: '关闭作者营销词 Hide marketing words' },
        newproperty52: { type: 'slider', min: 0, max: 1, value: 1, order: 142, text: '文字不透明度 Text opacity' },
      },
    },
  });

  assert.equal(props.volume, 0);
  assert.equal(props.clockopacity, 0);
  assert.equal(props.newproperty3, 0);
  assert.equal(props.newproperty22, 0);
  assert.equal(props.audioopacity, 0);
  assert.equal(props.newproperty52, 0);
  assert.equal(props.newproperty, false);
  assert.equal(props.timeswitch, false);
  assert.equal(props.calendar, false);
  assert.equal(props.visualizedaudio, false);
  assert.equal(props.mousetrail, false);
  assert.equal(props.newproperty19, false);
  assert.equal(props.newproperty21, false);
  assert.equal(props.day, false);
  assert.equal(props.week1, '0');
  assert.equal(props.timecombo, '1');
  assert.equal(props.clockstyle, '3');
  assert.equal(props.clocktype, '4');
  assert.equal(props.brhidemarketingwords, true);
  assert.equal('bluropacity' in props, false);
  assert.equal('clouds' in props, false);
  assert.equal('birds' in props, false);
  assert.equal('timeparallax' in props, false);
  assert.equal('day_night_settings' in props, false);
});
