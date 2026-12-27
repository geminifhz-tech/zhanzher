'use strict';
// 这层只处理用户交付的素材和我们自己的机位。展示专用结果不能进入这里。
const SpotKit = (() => {
  const fields = ['place', 'entry', 'camera', 'person', 'backdrop', 'method'];
  const titles = ['地点', '入口', '拍摄者', '人物', '背景', '拍法'];
  const clean = (x) => (typeof x === 'string' ? x.trim().slice(0, 220) : '');
  const onlyLinks = (text) =>
    typeof text === 'string' && /^https?:\/\/\S+(?:\s+https?:\/\/\S+)*$/i.test(text.trim());
  const usable = (x) => clean(x) && !/^(不详|未知|无|待核|未提供|null|unknown|[—-]+)$/i.test(x.trim());

  // 作者交件与合作方清单使用不同字段。权限由收件端传入，不能在文件内自行打开。
  function collect(form, consent) {
    if (consent?.local !== true) throw Error('请确认素材可在本机处理');
    if (onlyLinks(form.text)) throw Error('只有网址时请选择“仅有链接”');
    if (!(form.text?.trim() || form.image)) throw Error('请提供攻略或照片');
    const day = localDay();
    for (const d of [form.shot, form.published]) {
      if (d && (!isDate(d) || d > day)) throw Error('日期需真实有效，不能晚于今天');
    }
    if (form.shot && form.published && form.shot > form.published)
      throw Error('拍摄日期晚于发布日，请核对');
    if (form.text?.length > 8000) throw Error('每次请控制在 8000 字以内');
    return {
      id: form.id,
      channel: form.channel,
      name: clean(form.name) || '匿名投稿',
      text: form.text?.trim() || '',
      image: form.image || '',
      shot: form.shot || '',
      published: form.published || '',
      consent: { ...consent },
    };
  }
  function manifest(row, consent) {
    return collect(
      {
        channel: '合作清单',
        id: row.ref,
        text: row.guide,
        name: row.credit,
        shot: row.captured,
        published: row.posted,
      },
      consent,
    );
  }
  function isDate(s) {
    return (
      /^\d{4}-\d{2}-\d{2}$/.test(s) &&
      Number.isFinite(Date.parse(s)) &&
      new Date(s).toISOString().slice(0, 10) === s
    );
  }
  function localDay(offset = 0, date = new Date()) {
    const d = new Date(date);
    d.setDate(d.getDate() + offset);
    return [
      d.getFullYear(),
      String(d.getMonth() + 1).padStart(2, '0'),
      String(d.getDate()).padStart(2, '0'),
    ].join('-');
  }
  function parseCoordinates(value) {
    const p = (value || '')
      .trim()
      .split(/[,，]/)
      .map((s) => s.trim());
    if (p.length !== 2 || !p.every((s) => /^-?\d{1,3}(\.\d{1,8})?$/.test(s))) return null;
    const [lng, lat] = p.map(Number);
    if (Math.abs(lng) > 180 || Math.abs(lat) > 90 || (!lng && !lat)) return null;
    return [lng, lat].map((x) => +x.toFixed(6)).join(',');
  }
  function draft(raw, item, engine) {
    if (!item.consent.local || (engine === '视觉模型' && !item.consent.cloud))
      throw Error('缺少素材处理授权');
    if (!raw || typeof raw !== 'object') throw Error('草稿格式无效');
    const data = Object.fromEntries(fields.map((k) => [k, clean(raw[k])]));
    const quote = clean(raw.quote);
    return { data, engine, quote: quote && item.text.includes(quote) ? quote : '', status: 'review' };
  }
  function rules(item) {
    // 一个片段只对应一个机位。缺项一律留空。只有原文中明确的标记值才会进入表单。
    const parts = item.text.split(/^\s*---+\s*$/m).filter((s) => s.trim());
    if (parts.length > 8) throw Error('请分批导入，一次最多 8 处');
    return (parts.length ? parts : ['']).map((s) => {
      let raw = { quote: s.trim().slice(0, 180) };
      for (const line of s.split(/[\n；;]+/)) {
        const match = line.match(/^\s*([^:：]+)[:：](.*)$/);
        if (!match) continue;
        const idx = titles.indexOf(match[1].trim());
        if (idx >= 0) raw[fields[idx]] = match[2].trim();
      }
      return draft(raw, item, '本地规则');
    });
  }
  function review(row, values, audit) {
    const data = Object.fromEntries(fields.map((k) => [k, clean(values[k])]));
    if (!row.item.consent.local || !audit?.verified)
      throw Error('请先核实入口可通行、拍摄者站位和背景关系');
    for (const k of ['place', 'entry', 'camera', 'backdrop', 'method']) {
      if (!usable(data[k])) throw Error('还需补充' + titles[fields.indexOf(k)]);
    }
    const point = parseCoordinates(audit.point);
    if (audit.point?.trim() && !point) throw Error('入口需使用 GCJ-02 经度,纬度');
    return { ...row, data, point, group: row.group || row.id, status: 'ready', verifiedAt: localDay() };
  }
  function nav(row) {
    if (row.demo || row.status !== 'ready' || !row.item.consent.local || !parseCoordinates(row.point))
      return null;
    const url = new URL('https://uri.amap.com/navigation');
    url.searchParams.set('to', parseCoordinates(row.point) + ',' + row.data.entry);
    url.searchParams.set('mode', 'walk');
    url.searchParams.set('src', 'zhanzher');
    url.searchParams.set('callnative', '1');
    return url.href;
  }
  function recent(rows, group, by, days = 7, today = localDay()) {
    if (!['shot', 'published'].includes(by)) throw Error('日期类型错误');
    const since = new Date(today);
    since.setUTCDate(since.getUTCDate() - days + 1);
    const lower = since.toISOString().slice(0, 10);
    const seen = new Set();
    return rows
      .filter(
        (r) =>
          r.status === 'ready' &&
          r.group === group &&
          r.item.consent.local &&
          isDate(r.item[by]) &&
          r.item[by] >= lower &&
          r.item[by] <= today,
      )
      .sort((a, b) => b.item[by].localeCompare(a.item[by]))
      .filter((r) => {
        if (seen.has(r.item.id)) return false;
        seen.add(r.item.id);
        return true;
      });
  }
  function removeSource(rows, sourceId) {
    // 同一篇攻略的多个候选一起撤回。挂在消失机位下的独立复拍仍须重新核验。
    const keep = rows.filter((r) => r.item.id !== sourceId);
    const own = new Set(keep.filter((r) => r.status === 'ready' && r.id === r.group).map((r) => r.group));
    return keep.map((r) =>
      r.group && !own.has(r.group)
        ? { ...r, group: null, status: 'review', point: null, verifiedAt: null, followup: false }
        : r,
    );
  }
  function timeLeft(budget, legs) {
    if (!Number.isFinite(budget) || !legs.length || legs.some((n) => !Number.isFinite(n) || n < 0))
      return null;
    return budget - legs.reduce((a, b) => a + b, 0);
  }
  return {
    fields,
    titles,
    onlyLinks,
    collect,
    manifest,
    rules,
    draft,
    review,
    nav,
    localDay,
    parseCoordinates,
    recent,
    removeSource,
    timeLeft,
  };
})();
if (typeof module !== 'undefined') module.exports = SpotKit;
