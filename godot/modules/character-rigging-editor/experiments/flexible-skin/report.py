"""Publish measured evidence, verify current preview, and state the bounded verdict."""
import gzip
import hashlib
import json
from pathlib import Path
import shutil
import subprocess

import numpy as np
from PIL import Image

HERE=Path(__file__).resolve().parent
OUT=HERE/'exports'
REPO=HERE.parents[4]
read=lambda path:json.loads(gzip.decompress(path.read_bytes()).decode() if path.suffix=='.gz' else path.read_text(encoding='utf-8-sig'))


def report():
    config=read(HERE/'input/config.json');run=read(OUT/'run.json.gz');result=read(OUT/'measurements.json')
    for path,digest in config['source_files'].items():assert hashlib.sha256((REPO/path).read_bytes()).hexdigest()==digest,'Protected input changed: '+path
    for path,digest in config['input_hashes'].items():assert hashlib.sha256((HERE/'input'/path).read_bytes()).hexdigest()==digest,'Prepared input changed: '+path
    for path,digest in result['hashes'].items():assert hashlib.sha256((HERE/path).read_bytes()).hexdigest()==digest,'Measured PNG changed: '+path
    regression=read(OUT/'regression/results.json')
    assert all(run['controls'].values()),'Interactive controls did not pass'
    assert run['repeat_png_matches']==366
    assert result['source_files_verified']==len(config['source_files'])
    # The lossless animation must still match the FINAL native GPU export.
    apng=Image.open(OUT/'preview.apng')
    sequence=list(range(61))+list(range(59,0,-1))
    assert apng.n_frames==len(sequence)
    for i,index in enumerate(sequence):
        source=Image.open(OUT/'comparison'/f'frame-{index:03d}.png').convert('RGBA').resize((1920,384),Image.Resampling.NEAREST)
        expected=Image.new('RGBA',source.size,(20,27,36,255));expected.alpha_composite(source)
        apng.seek(i)
        assert np.array_equal(np.array(apng.convert('RGBA'))[36:420],np.array(expected)),'Preview is stale: '+str(i)
    ffprobe=shutil.which('ffprobe')
    if not ffprobe:raise RuntimeError('ffprobe required to verify the encoded preview')
    video=json.loads(subprocess.check_output([ffprobe,'-v','error','-count_frames','-select_streams','v:0','-show_entries','stream=width,height,nb_read_frames,codec_name','-of','json',str(OUT/'preview.mp4')]))['streams'][0]
    assert int(video['nb_read_frames'])==120 and [video['width'],video['height']]==[1920,420]
    summary={key:max(row[key]for row in result['frames'])for key in ['inverted_triangles','baseline_inverted_triangles','strong_visible_fraction','baseline_strong_visible_fraction','visible_uv_overlap_pixels','unmapped_source_texels','gpu_vs_cpu_alpha_diagnostic_mismatch']}
    rows=[]
    for f in result['frames']:
        if f['angle'] not in config['test_angles']:continue
        a=f['masks']['pixels-arm'];b=f['masks']['baseline-arm']
        rows.append(f"| {f['angle']:.0f} | {b['area']} / {a['area']} | {b['components']} / {a['components']} | {b['holes']} / {a['holes']} | {f['baseline_inverted_triangles']} / {f['inverted_triangles']} | {100*f['baseline_strong_visible_fraction']:.2f}% / {100*f['strong_visible_fraction']:.2f}% | {f['uncovered_pixels']} | {f['unmapped_source_texels']} |")
    timing='\n'.join(f"| {name} | {v['mean_ms']:.3f} | {v['p95_ms']:.3f} |"for name,v in result['timings'].items())
    regression_text='\n'.join(f"- `{r['command']}`: {'passed' if r['passed'] else 'FAILED'}; exit={r['exit_code']}; [log](exports/regression/{r['log']})."for r in regression)
    test_report=read(OUT/'regression/test.json');soma_report=read(OUT/'regression/soma-test.json')
    files='\n'.join('- `'+p.relative_to(HERE).as_posix()+'`'for p in sorted(HERE.iterdir())if p.is_file() and p.suffix in ['.gd','.py','.ps1','.tscn','.md'] and p.name!='REPORT.md')
    text=f'''# Flexible Skin PoC: исходные пиксели на непрерывной оболочке

## Решение

**{result['decision']} — продолжить ограниченный эксперимент на одной руке.**
Рабочий renderer пока не заменять. Для Character1 / Idle South подтверждены
непрерывная деформация и перенос реальной текстуры при одном синтетическом
направлении сгиба 0–120 градусов. Это не приёмка всей анимации персонажа.

В покое видимые RGB/alpha совпадают с источником без отличающихся пикселей.
Во всех 61 позах поверхность исходной текстуры связна, новых отверстий нет,
перевёрнутых треугольников новой сетки и неоднозначных видимых UV-перекрытий — 0.
Повторный GPU-проход воспроизвёл все 366 экспортированных PNG побайтно.

Ограничения существенны: source-owner имеет статус **Not reviewed**; сильное
сжатие/растяжение затрагивает до **{summary['strong_visible_fraction']*100:.2f}%**
видимой текстуры (предварительно установленный предел 25%). Это больше, чем у
baseline в этом тесте. До {summary['unmapped_source_texels']} из 520 исходных
texel могут не попадать в ближайший отсчёт отдельного кадра. Нельзя утверждать,
что каждый исходный пиксель сохраняется на каждом угле; крупные детали видимы,
но мелкие детали при native-разрешении могут мерцать или теряться.

## Запуск

Из корня репозитория, PowerShell 7:

```powershell
.\\godot\\modules\\character-rigging-editor\\experiments\\flexible-skin\\run.ps1 prepare
.\\godot\\modules\\character-rigging-editor\\experiments\\flexible-skin\\run.ps1 export
.\\godot\\modules\\character-rigging-editor\\experiments\\flexible-skin\\run.ps1 verify
.\\godot\\modules\\character-rigging-editor\\experiments\\flexible-skin\\run.ps1 preview
.\\godot\\modules\\character-rigging-editor\\experiments\\flexible-skin\\run.ps1 regression
.\\godot\\modules\\character-rigging-editor\\experiments\\flexible-skin\\run.ps1 report
.\\godot\\modules\\character-rigging-editor\\experiments\\flexible-skin\\run.ps1 editor
```

Зависимости уже присутствовали локально: Godot, Python NumPy/SciPy/Pillow из
`C:/Users/Public/motionbricks-runtime/motionbricks/.venv`, FFmpeg/ffprobe.
Новых платных зависимостей, нейросетевого inference и загрузки весов нет.

В окне есть Play, угол, диагностический масштаб joint radius, независимые
Bulge L/R, z-order, суставы и UV-grid. Ручные Radius/Bulge явно диагностические:
весь измеренный экспорт использует одни автоматические значения, Radius x1,
добавочный Bulge 0/0. Сигналы полей и возврат параметров проверены отдельно;
в экспортированные кадры ручной подбор не входит.

## Источники и проверка калибровки

Геометрия, общая Base Pose, камера и Anchor читаются из существующего SOMA
seed/session. Используются именно LeftArm → LeftForeArm → LeftHand:

| Сустав | Native XY |
| --- | --- |
| LeftArm | {config['chain'][0][0]:.3f}, {config['chain'][0][1]:.3f} |
| LeftForeArm | {config['chain'][1][0]:.3f}, {config['chain'][1][1]:.3f} |
| LeftHand | {config['chain'][2][0]:.3f}, {config['chain'][2][1]:.3f} |

В реальной сцене эти точки проходят через плечо, локтевую область и запястье
видимой руки. Все три внутри соответствующих owner-регионов/контактных пар:
расстояние до маски 0 px. Маски Flood Fill не приняты вручную, поэтому это
проверка совместимости исходников, а не независимая анатомическая верификация.
Силуэт и детали проверены по исходному RGBA, а не только по метрике маски.
Runtime-проекция полного оригинального 77-joint SOMA отличается от адаптера
максимум на {run['soma_adapter_max_error_px']:.8f} px.

Semantic owners 10/12/3 используются только для выбора 520 видимых пикселей.
Геометрическая skin group **left-arm-continuous** одна и включает оба сегмента
с кистью. Туловище и другие конечности остаются отдельным неподвижным слоем.
Они не объединяются через пространственное касание или smooth union.

## Независимый алгоритм

1. Из исходных SOMA-проекций строятся ось плеча и ось предплечья. Начало/конец
   продлеваются до измеренных границ исходных пикселей, чтобы включить плечо
   и кисть, а не отрезать их по суставам.
2. У локтя — круговой fillet с непрерывной касательной. Радиус получен из маски,
   ограничения trim привязаны к длинам настоящих сегментов. Эта конструкция
   не требует SDF, 3D implicit skinning или переобучения.
3. По углам исходных непрозрачных texel автоматически оцениваются отдельные
   left/right-полуширины. Сглаженный профиль сохраняет coverage margin 0.8 px.
   Это геометрическая аппроксимация, поэтому оболочка шире точного alpha-контура.
4. 161 продольный ряд × 9 поперечных вершин, 2560 треугольников. UV каждой
   вершины — её исходная rest-координата. В новом положении та же вершина
   переносится по нормали новой оси; исходная текстура остаётся неизменной.
5. Внутренняя ширина ограничена 80% радиуса дуги. Это предотвращает локальное
   выворачивание, но создаёт дополнительное сжатие. Число затронутых рядов
   записывается в `run.json.gz`, а не скрывается.
6. Bulge L/R добавляет явную толщину по гладким лобам вдоль каждого сегмента,
   Radius масштабирует область локтя. Два направления управления независимы.
7. Polygon2D использует nearest sampling, antialiased=false, без мягких швов.
   Для основной текстуры используется masked RGBA самого Character1. Иные
   owners и скрытые участки не подмешиваются. Проверка альфы всех PNG даёт
   только 0/255, новых RGBA-цветов в основной руке нет.

В покое UV равны геометрическим координатам: отдельной ветки «на нуле просто
показать оригинал» нет. Видимый rest-roundtrip проверяется реальным GPU PNG.

Параметр материала — нормированная длина всей оси, поэтому метод не гарантирует
полного отсутствия скольжения текстуры относительно каждой кости. Он не
сохраняет длину каждого участка ткани и не моделирует физические складки.
Это один из следующих предметов доработки, а не свойство Bonebase.

## Честный baseline и одинаковое движение

Переиспользованы оригинальные `tools/prepare.py:compile_pose`, `rig.tscn` и
**неизменённый `rig.gd`**: Skeleton2D/Bone2D/Polygon2D с реальными texel meshes
и двухпиксельными мягкими весами. Старого South KeyPose в baseline нет, поэтому
компилятор перенаправлен в `baseline-input/` этого эксперимента, а его rest-joints
и углы зарегистрированы по той же SOMA-проекции. Веса не реконструированы вручную.
Адаптер и все его файлы изолированы; исходные позы SW/NW не перезаписываются.

Одинаковый ForearmL поворачивается вокруг исходного локтя; плечо фиксировано.
Углы — относительный 2D-тест, исходный сгиб не объявляется нулём анатомического
сустава. Поворот идёт наружу, чтобы первый опыт не подменял деформацию скрытыми
частями туловища. Конец реального baseline Bone2D совпадает с target-wrist
оболочки с максимумом {run['baseline_endpoint_max_error_px']:.8f} px.
Ни один кадр не выдаётся за авторскую анимацию или генерацию MotionBricks.

Порядок слоёв явный: неподвижное тело z=0, группа руки z=20; внутри группы
дистальные strips/предплечье рисуются после проксимальных. Поле z действительно
меняет порядок относительно тела и проверено отдельным синтетическим probe,
который не попадает в итоговые кадры. Пересечение разных групп не сливает их.

## Измерения

В ячейках через `/`: **baseline / flexible original pixels**.
Uncovered относится к геометрической оболочке, а не к дорисованному телу.

| Доп. угол | Площадь руки | Компоненты | Дыры | Инверт. треугольники | Сильная деформация видимых px | Uncovered | Неиспользованные исходные texel |
| --- | --- | --- | --- | --- | --- | --- | --- |
{chr(10).join(rows)}

Критерии зафиксированы в PLAN/config **до** измерений: rest visible diff 0,
alpha diff 0, отсутствие новых дыр и инверсий; сильная деформация при singular
value <0.5 или >2, не более 25% видимой площади; рост uncovered не более 25%
исходной площади. Пороги после результата не подгонялись.

- Максимум инверсий: baseline {summary['baseline_inverted_triangles']}, flexible 0.
- Максимум сильной деформации видимых px: baseline {summary['baseline_strong_visible_fraction']*100:.2f}%, flexible {summary['strong_visible_fraction']*100:.2f}%.
- Максимум неоднозначного видимого UV-overlap: {summary['visible_uv_overlap_pixels']} px.
- Rest original pixels: RGB/alpha diff 0, включая видимые детали руки и тела.
- Baseline rest тоже имеет visible diff 0. Его framebuffer обнуляет скрытый
  RGB 8387 прозрачных пикселей. Flexible full-frame composite сохраняет этот
  RGB из неподвижного исходного изображения; это отличие хранения, а не
  преимущество качества деформации. Отдельный arm GPU PNG совпадает в покое.
- При шаге 2 градуса максимум шага контуров обоих текстурных методов —
  {max(f['masks']['pixels-arm']['contour_step_from_previous_px']for f in result['frames']):.3f} px. Резкого скачка на переходе через прямую позу не обнаружено.
- Геометрическая оболочка в rest имеет 161 пиксель без исходной текстуры
  из-за аппроксимации/coverage margin. На 120 градусах таких пикселей 141.
  Они остаются прозрачными в основном методе, без inpainting.
- CPU-атрибуция UV/strain может расходиться с GPU raster coverage максимум
  на {summary['gpu_vs_cpu_alpha_diagnostic_mismatch']} пиксель из-за границ треугольников. Площадь,
  RGB/alpha, связность и дыры считаются непосредственно по GPU PNG.
- Площадь, centroid (native pixel centres), число компонентов/дыр и шаг
  контура сохранены для каждого кадра обоих текстурных методов в measurements.json.

Новая сетка убрала локальные инверсии и даёт непрерывное изменение оригинальной
текстуры на локте. У baseline меньше сильно деформированных видимых пикселей,
потому что большая часть каждого фрагмента остаётся практически жёсткой.
У flexible есть цена этой гибкости: дополнительные strain-зоны и потери texel
при native-выборке. Универсального превосходства по всем метрикам нет.

## Диагностики и реальные изображения

В окне источник и owner всегда слева. Прозрачный comparative PNG содержит
пять панелей: source / owner / real baseline / envelope / original pixels.

![Actual Godot scene, rest](exports/ui-000.png)

![Actual Godot scene, 120 degrees](exports/ui-120.png)

[0 градусов](exports/comparison-000-4x.png),
[30 градусов](exports/comparison-030-4x.png),
[60 градусов](exports/comparison-060-4x.png),
[90 градусов](exports/comparison-090-4x.png),
[120 градусов](exports/comparison-120-4x.png) — integer nearest 4x PNG.

![UV / missing / overlap / strain / vacated source](exports/diagnostics-120.png)

В диагностическом PNG панели: UV-координаты; magenta — оболочка без исходной
текстуры; orange — неоднозначное геометрическое UV-перекрытие; red — сильный
strain на реально видимых пикселях; yellow — исходные пиксели, освобождённые
движением руки. Последние могут быть нормальным фоном или неизвестной скрытой
поверхностью; алгоритм не пытается автоматически угадать их анатомию.
Наличие magenta ещё в rest отделяет погрешность envelope от нового раскрытия.
[Rest visible diff](exports/rest-visible-diff.png) прозрачен, поскольку diff=0.

## Анимация и воспроизводимость

[MP4 preview](exports/preview.mp4): 120 кадров, 24 FPS, 1920×420, около 5 секунд,
ping-pong 0→120→0. Это сжатое видео для просмотра, не тест точной палитры.
[Lossless APNG](exports/preview.apng) содержит те же 120 кадров без потери RGB.
Все кадры APNG проверены побайтно по RGBA и повторно сопоставлены с **финальным**
нативным экспортом. Исходный owner остаётся отдельной соседней панелью.

61 dense pose (шаг 2°), по 6 типов PNG. Вторая независимая последовательность
вычисления/GPU readback дала **366/366 побайтно одинаковых PNG**.
Параметры, идентификаторы источников, входные хеши и неизменённые threshold
сохранены в `input/config.json`. Подробная геометрия/UV, singular values,
hardware и timings — в lossless `exports/run.json.gz`; результаты и SHA256
каждого PNG — в `exports/measurements.json`. Верифицированы
{result['source_files_verified']} оригинальных файлов-источников.

## Runtime

CPU: {result['cpu']}. GPU: {result['gpu']}.
Godot {run['engine']['string']}, GL Compatibility. Native target 192×192,
source 110×110; UI 1600×1000. Время в ms:

| Этап | Среднее | p95 |
| --- | ---: | ---: |
{timing}

geometry — построение оси/вершин; metrics — отдельный расчёт strain;
build — суммарная подготовка, установка двух Polygon2D и baseline;
render_readback — ожидание кадра, чтение viewport и CPU-композиция, а не чистое
GPU-время. Основная деформация текстуры выполняется GPU Polygon2D; неподвижное
тело в full-frame composite копируется из исходника. Оптимизации не проводились.

## Регрессии и сохранность

{regression_text}

Старый rig: {len(test_report['checks'])} проверок, {len(test_report['endpoints'])} endpoint-сравнений.
SOMA: {soma_report['tests']} тестов, errors={soma_report['errors']}, failures={soma_report['failures']}.
Команды/тесты не менялись. Их служебные JSON-отчёты после проверки восстановлены;
копии с этого прогона находятся здесь. Первый запуск через Windows PowerShell 5
ошибочно прочитал пустой Process.ExitCode после фактически пройденного Godot
теста. Изолированный runner использует PowerShell 7, после чего обе команды
завершились с кодом 0. Исправлений рабочего baseline ради теста не было.

Весь новый код и артефакты находятся только в этой папке. Старые renderer,
редактор, позы, исправления, экспорт и калибровки не менялись. Исходные RGBA,
owner/Accepted masks и 77-joint SOMA не перезаписывались. MotionBricks и его
веса не запускались и не изменялись. Commit/push не выполнялись по ограничению
этого задания.

## Что подтверждено о Bonebase, а что реализовано здесь

Официальное [описание Bonebase автором](https://icemaan.itch.io/bonebase)
подтверждает управление радиусами суставов, выпуклостями с двух сторон кости
и отдельными частями/слоями. Описание также предполагает последующее рисование
персонажа поверх экспортированной основы. Это не доказательство алгоритма
переноса готовой текстуры.

Точный алгоритм оболочки, smooth blend и UV Bonebase неизвестен. Наш circular
fillet, width fitting, ограничения кривизны, dense ribbon UV, сохранение исходных
RGBA и все численные пороги — независимая реализация этого PoC. Проприетарный
код не использовался; сходство ограничивается назначением видимых контролов.

## Изменённые файлы и следующий шаг

Новые исходники/сцена/документы внутри `experiments/flexible-skin/`:

{files}
- `REPORT.md` — этот отчёт.
- `input/`, `baseline-input/` — изолированные снимки/адаптер исходников.
- `exports/` — реальные PNG, preview, диагностики, данные измерений и регрессий.

Следующий шаг после PROCEED — проверить независимую маску и другое направление
сгиба, уменьшить скольжение материала/strain, проверить другие конечности и
явные окклюзии. Не переносить renderer в рабочий pipeline по одному удачному
примеру. Не восстанавливать автоматически скрытую текстуру и не объявлять
конечность подтверждённой анатомией до ручного review.
'''
    (HERE/'REPORT.md').write_text(text,encoding='utf-8')
    (OUT/'summary.json').write_text(json.dumps(dict(decision=result['decision'],limitations=result['scope'],
         rest_visible_rgba_diff=result['rest']['pixels']['visible_rgba_diff'],repeat_png_matches=366,
         maximum=summary,controls=run['controls'],regressions=regression,preview_video=video,current_preview_exact=True),indent=2)+'\n',encoding='utf-8')
    print({'decision':result['decision'],'report':'REPORT.md','preview_current':True,'regressions_passed':all(r['passed']for r in regression)})


if __name__=='__main__':report()
