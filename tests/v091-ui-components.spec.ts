// @vitest-environment jsdom
import { flushPromises, mount } from '@vue/test-utils';
import { createPinia, setActivePinia } from 'pinia';
import { createMemoryHistory, createRouter } from 'vue-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import JianpuScoreViewer from '../src/components/JianpuScoreViewer.vue';
import SegmentedControl from '../src/components/ui/SegmentedControl.vue';
import { parseMusicXml } from '../src/engine/score/musicxml-parser';
import { useLibraryStore } from '../src/stores/library';
import { useUiStore } from '../src/stores/ui';
import EarTrainingView from '../src/views/EarTrainingView.vue';
import SettingsView from '../src/views/SettingsView.vue';

function createTestRouter(initialPath = '/') {
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [{ path: '/:pathMatch(.*)*', component: { template: '<div />' } }],
  });
  void router.push(initialPath);
  return router;
}

function buildMultiMeasureXml(measureCount: number): string {
  const measures = Array.from({ length: measureCount }, (_, idx) => {
    const step = ['C', 'D', 'E', 'F'][idx % 4];
    const attrs =
      idx === 0
        ? `<attributes><divisions>1</divisions><key><fifths>0</fifths></key><time><beats>2</beats><beat-type>4</beat-type></time><staves>2</staves><clef number="1"><sign>G</sign><line>2</line></clef><clef number="2"><sign>F</sign><line>4</line></clef></attributes>`
        : '';
    return `<measure number="${idx + 1}">${attrs}
      <note><pitch><step>${step}</step><octave>4</octave></pitch><duration>1</duration><voice>1</voice><type>quarter</type><staff>1</staff></note>
      <note><pitch><step>G</step><octave>4</octave></pitch><duration>1</duration><voice>1</voice><type>quarter</type><staff>1</staff></note>
      <backup><duration>2</duration></backup>
      <note><pitch><step>C</step><octave>3</octave></pitch><duration>2</duration><voice>2</voice><type>half</type><staff>2</staff></note>
    </measure>`;
  }).join('\n');

  return `<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="3.1">
  <part-list><score-part id="P1"><part-name>Piano</part-name></score-part></part-list>
  <part id="P1">${measures}</part>
</score-partwise>`;
}

describe('v0.9.1 Core UI Component Behavior (@vue/test-utils)', () => {
  beforeEach(() => {
    setActivePinia(createPinia());
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('1. SettingsView: 清空全部数据触发二次确认框，取消不执行，确认后才执行 clearAllData()', async () => {
    const pinia = createPinia();
    setActivePinia(pinia);
    const router = createTestRouter('/settings');
    await router.isReady();

    const libraryStore = useLibraryStore();
    const uiStore = useUiStore();
    const clearSpy = vi.spyOn(libraryStore, 'clearAllData').mockResolvedValue();

    const wrapper = mount(SettingsView, {
      global: {
        plugins: [pinia, router],
      },
    });

    // 初始确认框关闭
    expect(wrapper.find('[data-testid="settings-clear-dialog"]').exists()).toBe(false);

    // 点击「清空全部数据」打开二次确认框，尚未调用 clearAllData
    await wrapper.get('[data-testid="settings-clear-all-btn"]').trigger('click');
    await flushPromises();
    const dialog = wrapper.get('[data-testid="settings-clear-dialog"]');
    expect(dialog.attributes('role')).toBe('alertdialog');
    expect(dialog.attributes('aria-modal')).toBe('true');
    expect(clearSpy).not.toHaveBeenCalled();

    // 点击「取消」关闭，仍未调用 clearAllData
    await wrapper.get('[data-testid="settings-clear-cancel-btn"]').trigger('click');
    await flushPromises();
    expect(wrapper.find('[data-testid="settings-clear-dialog"]').exists()).toBe(false);
    expect(clearSpy).not.toHaveBeenCalled();

    // 再次打开并点击「确认永久清空」后真正触发 clearAllData 并关闭弹窗 + 提示 toast
    await wrapper.get('[data-testid="settings-clear-all-btn"]').trigger('click');
    await flushPromises();
    await wrapper.get('[data-testid="settings-clear-confirm-btn"]').trigger('click');
    await flushPromises();
    expect(clearSpy).toHaveBeenCalledTimes(1);
    expect(wrapper.find('[data-testid="settings-clear-dialog"]').exists()).toBe(false);
    expect(uiStore.currentToast).not.toBeNull();

    wrapper.unmount();
  });

  it('2. EarTrainingView: 初始 0 次作答准确率显示 "--"，绝不虚标 "100%"', async () => {
    const pinia = createPinia();
    setActivePinia(pinia);
    const router = createTestRouter('/ear-training');
    await router.isReady();

    const wrapper = mount(EarTrainingView, {
      global: {
        plugins: [pinia, router],
      },
    });
    await flushPromises();

    const accText = wrapper.get('[data-testid="ear-accuracy-value"]').text().trim();
    expect(accText).toBe('--');
    expect(accText).not.toContain('100%');

    wrapper.unmount();
  });

  it('3. SegmentedControl: 标准 radiogroup / radio 语义、roving tabindex 与方向键切换', async () => {
    const pinia = createPinia();
    setActivePinia(pinia);

    const wrapper = mount(SegmentedControl, {
      attachTo: document.body,
      props: {
        modelValue: 'a',
        ariaLabel: 'Mode Group',
        options: [
          { value: 'a', label: 'Alpha' },
          { value: 'b', label: 'Beta' },
          { value: 'c', label: 'Gamma' },
        ],
      },
      global: {
        plugins: [pinia],
      },
    });

    const group = wrapper.get('[role="radiogroup"]');
    expect(group.attributes('aria-label')).toBe('Mode Group');
    const radios = wrapper.findAll('[role="radio"]');
    expect(radios).toHaveLength(3);
    expect(radios[0].attributes('aria-checked')).toBe('true');
    expect(radios[0].attributes('tabindex')).toBe('0');
    expect(radios[1].attributes('aria-checked')).toBe('false');
    expect(radios[1].attributes('tabindex')).toBe('-1');

    await radios[0].trigger('keydown', { key: 'ArrowRight' });
    expect(wrapper.emitted('update:modelValue')?.[0]).toEqual(['b']);

    await wrapper.setProps({ modelValue: 'b' });
    const radiosUpdated = wrapper.findAll('[role="radio"]');
    expect(radiosUpdated[1].attributes('aria-checked')).toBe('true');
    expect(radiosUpdated[1].attributes('tabindex')).toBe('0');

    await radiosUpdated[1].trigger('keydown', { key: 'ArrowLeft' });
    expect(wrapper.emitted('update:modelValue')?.[1]).toEqual(['a']);

    await radiosUpdated[0].trigger('keydown', { key: 'End' });
    expect(wrapper.emitted('update:modelValue')?.[2]).toEqual(['c']);

    await radiosUpdated[2].trigger('keydown', { key: 'Home' });
    expect(wrapper.emitted('update:modelValue')?.[3]).toEqual(['a']);

    wrapper.unmount();
  });

  it('4. JianpuScoreViewer: 在 A-B 循环下接收全局 currentStepIndex 准确高亮对应 data-active-step="true" 拍位列', async () => {
    const pinia = createPinia();
    setActivePinia(pinia);

    // 10 小节、每小节 2 个全局步进（第 5 小节从 global stepIndex = 8 开始）
    const parsed = parseMusicXml(buildMultiMeasureXml(10), { id: 'jianpu-active-test' });
    expect(parsed.steps[8].measureNumber).toBe(5);

    const wrapper = mount(JianpuScoreViewer, {
      props: {
        score: parsed,
        currentStepIndex: 8,
        currentMeasureNumber: 5,
        noteJudgments: {},
        loopEnabled: true,
        loopStartMeasure: 5,
        loopEndMeasure: 6,
        canSeek: true,
      },
      global: {
        plugins: [pinia],
      },
    });
    await flushPromises();

    let activeCols = wrapper.findAll('[data-active-step="true"]');
    expect(activeCols).toHaveLength(1);
    expect(activeCols[0].classes().some((c) => c.includes('ring-1'))).toBe(true);

    // 推进到全局 stepIndex = 10（第 6 小节第 1 拍）
    await wrapper.setProps({ currentStepIndex: 10, currentMeasureNumber: 6 });
    await flushPromises();
    activeCols = wrapper.findAll('[data-active-step="true"]');
    expect(activeCols).toHaveLength(1);

    wrapper.unmount();
  });
});
