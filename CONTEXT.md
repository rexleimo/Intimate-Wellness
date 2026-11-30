# 项目上下文

## 当前指令（2026-11-30，优先于下方历史）

用户要求撤销所有独立盆腔子工程版本，保留当前主应用。`models/pelvic-independent` 与 `models/pelvic-rebuild` 已从工作区撤下，不再运行、恢复或开发这些子工程及其 3027/3028 查看器。

主应用以 Git 初始快照 `6fca3e37d` 为保留基线，入口为 `npm run dev`（3016）。本地只有该初始提交，未找到可单独指认的 merge 提交；撤销不修改主应用源码、资源或依赖。边界见 `docs/adr/0016-retire-pelvic-subprojects.md`。

## 历史记录（已被当前指令覆盖）

> 2026-11-30 最新：offset50-main03已1800s外部超时，17保存状态到.546821209s/原生分段曲线手柄25.2320653495mm，全部独立物理门通过（swept10nm/端点无交/正J/区域strain/hard点/handle），峰值组织位移仅.0124295302mm、minJ.997617485、maxUtil.0132411673，非完整.55s区间或动画验收。最新检查点在step16保存，下一step17/.546902s迭代被截断不取用。真实rest/last×4视图已捕获并看last-entry，零页面错；解剖缺项不变。
>
> 当前唯一物理后台为隔离续算`first-contact-offset50-resume-main04`，shell `sh_22b8caba8001OtXzLHSb51gsow`/PID64340；命令`node models/pelvic-rebuild/run.mjs resume_febio_entry.py --source first-contact-offset50-main03 --label first-contact-offset50-resume-main04 --timeout 7200`。source/几何/prop/nativeXML/binary/末记录与dmp marker先验通过；复制6个native文件逐个SHA校验，source目录保留。checkpoint SHA1b48f01ab20148bedea0d29f9785fda41895f61bdb279ac10297d03f2ef12b7f；实际原生日志已确认Restarting from time .546821。目标仍.55s，不重算前段、无物理/门放松，只增加外部运行时限。结束还要全轨迹独立检查、源artifact未变、prefix精确未变及native重启时间检查。等自动通知，勿轮询/重复。新resume脚本归档在run/sources；旧失败main02 dmp仍不可用。
>
> 公共页最新只读实测已再次由其他发布过程改为配套439帧/mechanism-illustration/trajectory515758272B、Range206，不再是缺失文件状态；本轮保留该完整发布，不能继续声称当前962帧。浏览器检查原按report不含首帧+1，439示意含首帧导致recover越界；`check_viewer.py`已按report与frameCount计算offset，并拒绝不一致计数。`viewer-current439-fixed-main04`真实桌面手机五阶段全播放、暂停/步进/拖动/复位及几何视图均过、零pageerror。当前439仅机制示意且acceptancefalse，不是本轮FEBio结果；前轮962恢复与439缺轨迹故障证据全保留。整体模型/动画仍NOT ACCEPTED，原3027唯一地址保持。

> 2026-11-30 重启保真已通过：`native-restart-coupon-main02`正常exit0、2001采样到2s，与未中断对照同采样时刻；真实中断prefix到.264s，经native -r续算，max位移差1.00003e-13mm，源目录所有artifact哈希未变。sourcecheckpointSHA4c66f37751518c9d61697a413970300777a850863a8ff654a8b05c84ec002477。仅支撑coupon重启保真，不能当full失败checkpoint合格；该小样后台已结束。当前只剩完整网格offset50-main03 shell sh_22b6cc9b8001eCpLwIL2y7WRz2；已针对配置实际核对原生日志aggressiveness1、retrydt.1375/.06875/.034375/.0171875，几何折半生效，尚待完整结果。最新6个修改模块Ruff通过。整体NOT ACCEPTED，3027已恢复962帧且桌面手机实测通过。

> 2026-11-30 重启保真小样状态更新：`native-restart-coupon-main01`在dt.0002的未中断对照阶段达到120s外部时限，尚未执行restart，不能说重启失败或通过；失败report/native日志保留。改为已验证支撑精度的dt.001做同一保真问题，当前小样后台`native-restart-coupon-main02` shell `sh_22b7863ab0019p6R9uEJQVD10k`/PID49792，完整网格后台仍offset50-main03不变。新restart脚本异常也落盘false report；无原生物理标准放松。

> 2026-11-30 最新权威状态：adaptive-main02已达到1800s外部时限，非仍运行。9个完整节点状态到.547068739s；独立v2审核第一次失败为.546577778→.546740741s，5个prop-tip/reproductive入口真实零间隔边边穿越，最早toi.4494400/前间隙4.63288µm，端点也有交；tet正体积/区域strain仍低不能替代碰撞门。最后clear状态.546577778s/手柄25.2103982864mm。最新state.dmp1169863938B/SHA a6a7c41d1b9cab7b2469a3e8cc15826ff774d3c6bbab810dbd62df216edaf85d对应拒绝几何，不能作为合格态续算。证据该run/report.json、prefix-audit-v2.json（修正手柄参考为原生XML分段曲线，maxerror<4e-8mm，原误判保留）、first-collision-primitives.json。新audit_stopped_febio/febio_collision_probe负责无重算取证。实际rest/last8图已捕获且看last-entry，零页面错误；属于失败态诊断。
>
> 原cutback.5未实际折半：官方Retry默认aggressiveness0走线性减量；新输入显式aggressiveness1。当前唯一完整网格物理后台`first-contact-offset50-main03`，shell `sh_22b6cc9b8001eCpLwIL2y7WRz2`/PID52380，参数`--contact-offset-mm .05`，同冻结模型/原柔性S/有限组织支撑/driver/目标.55s25.515mm，只做数值contact offset敏感性（1→50µm）+正确几何缩步，非已选定物理厚度；独立10nm门/应变限不变。先行flat contact正负/卸载小样`contact-offset50-static-main06`通过，minGap.0499965755mm；曲面全模型待通知，不轮询重复。另有小型重启保真后台`native-restart-coupon-main01` shell `sh_22b75eff6001MUXqJS1VTCBj9R`/PID66208，对真实中断/dump/-r与未中断解析支撑轨迹比较，结果尚待；runtime新增restart选项，不能提前声称全网格可恢复。
>
> 本轮发现并修复原地址播放回归：HTTP preview439帧/mechanism-illustration/acceptancefalse，但trajectory.bin404且本地缺失，非本轮发布；无活动fast_animate进程。保留该preview到`output/febio-material-capability/public-playback-repair-main01/preserved-mechanism-preview.json`，原fast-animation/export完整pending二进制及全部源码保留。核对previous-playback匹配962帧/128179点后恢复原已授权可用基线，不发布新候选；轨迹1479698376B/SHA111c38c96dad091cfe9599278d1e21d850c9303e10dd81ad60a21bc7dec3bdda。Range206/精确size通过；`viewer-restored-main02`实际桌面手机完整五阶段、暂停/步进/拖动/复位/几何视图全过、零pageerror，HTTP/localpreviewSHA e373d75b2abdceede017a4d5c1ab8882635fe4d214ccc509d6083e316eac495f。原server无需重启，保持3027唯一入口，整体NOT ACCEPTED。

> 2026-11-30 实际外观复核：`inspect_febio.py first-contact-main01`已实跑，原生rest/末提交姿态×四视图8图均捕获，零pageerror，保存`output/febio-material-capability/first-contact-main01/diagnostic-native/`。实际查看rest-front/last-section/last-entry；附件缺失、阴道壁光滑无力学皱襞、支撑区块状，明确外观仍失败。main01末态接触前，不能当形变图。脚本只浏览器本地responseoverride，未改3027发布或新入口；静态illustrative附件/皱襞未装进机械模型，不可靠补静态装饰冒充耦合。当前仍等adaptive-main02完成通知。

> 2026-11-30 最新首次接触结果与续作：`first-contact-main01` code1/82.485s，仅.275s手柄4.869375mm接触前平衡提交；原prop节点/tet/完整surface导入审核均过。下一粗步到.55s在Newton出现4049负J，未提交，不是接触能力通过。日志另建议sliding-elastic非对称矩阵。当前唯一物理后台换为`first-contact-adaptive-main02`，shell `sh_22b4b12c9001p9We12wK28Px4o`/PID34452；同几何/材料/有限组织支撑/目标，仅启用native default time_stepper、cutback.5/maxretries14/dtmin78.125µs、非对称solver，并`-dump state.dmp`每提交步存native重启。目标仍准静态.55s/25.515mm，非动态周期；全表面六对接触且独立CCD含self，但native self-contact响应尚缺。等通知不轮询/重复；失败证据保留。新增`inspect_febio.py`可将真实native rest/末提交状态通过既有browser-local response overrides捕获四角度，尚待实跑；不修改原3027发布或新开入口。下方main01“当前后台”已过时。

> 2026-11-30 最新续作：官方FEBio Skyline与MKL/Pardiso均已构建并实跑，非下方旧“仍在构建”。MKL2026缺旧接口失败，隔离MKL2024.2.2兼容构建通过，官方源码未改；`pardiso-build-mkl2024/build-report.json`固定binarySHA b60ac32354bcad400ad2acc5092d677b460080cd36daf6ae8f2dbeec1874c4bf，coupon process实测pardiso。Ogden两指数解析全过；有限软弹簧F/k/卸载、Newmark动态mass damping15及k/m625解析均过。rhoi.5在dt.001支撑误差.000262433mm失败，dt10µs误差3.39547e-6mm通过，不能据此宣称粗步全模型动态准确。动态接触dt.05/.025均7.3s正负对照通过：最小间隙.990472/.994566µm、J>.716，最终位移<7.1e-13mm/速度<1.7e-10mm/s。修正的是coupon原生残差floor到1e-24N²（比默认严1万倍），独立CCD10nm/位移/速度门不变；原失败记录全保留。详细公式/限制/label在`docs/research/pelvic-material-capability-20261130.md`。
>
> `frozen-mesh-scale-main01`通过独立XML全量往返审核与实际微载Pardiso求解：157102节点/713490tet、2567hard点/10266有限软点，全部坐标/拓扑/region/质量刚度保持，minJ.999999930436/固定点零移/27.25s。仅组织规模测试，不是接触或动画。新模块febio_runtime/material/contact/support/mesh_probe/mesh_audit，定向Ruff通过；CRG未索引这些文件，零命中非结构覆盖证据。
>
> 当前唯一物理后台`first-contact-main01`，shell `sh_22b479bc20010yYucFCMDG0ZT7`/PID48488，命令`node models/pelvic-rebuild/run.mjs febio_entry_probe.py --label first-contact-main01 --build-report E:/coding/nswt/models/pelvic-rebuild/output/febio-material-capability/pardiso-build-mkl2024/build-report.json`。原refined-bulk49 JSON SHA a17d425c27c3f77daf0b0be506c01bf0c863c231023861bc8de6abf94ef6fb74 +同runtime/output/prop-original-S.json；原220mm柔性道具/姿态/初始间隙保留，只baseNodes驱动，组织原hard/soft保持。候选tissue Ogden m6/prop m2保持初始模量但不是旧SNK1大变形本构；未标定。仅两步准静态到.55s/手柄25.515mm首次接触能力，非动态或完整周期。六对完整surface sliding-elastic/two_pass/1µm offset，独立CCD仍10nm且包含self；尚无native self-contact响应，必须明示缺项。等通知不轮询重复；完成读report、原生日志、独立形变及实际截图。所有新结果在output/febio-material-capability/；原3027旧962帧未替换，整体NOT ACCEPTED。

> 2026-11-30 组合对照已结束，当前仅官方材料能力构建：`rounded-entry05-refined-bulk49-load-probe` code1，1451.85s，83姿态/native82/time.65；下一提议.655s整段CCD通过但会阴strain超限主动停止。`diagnose_material --rejected`新功能实跑复现util1.03083380035，cell574477 rest中心[1.282,-6.345,1.008]mm/最大伸长1.61850028/strain.61850028>既有限.6；同态阴道util.89619914，无翻转。不是本次末步CCD失败或原生crash。已完成audit/真实8视图捕获。新增诊断--rejected与max-strain-cell位置；与原live observer精确吻合，Ruff通过。未放松限值或发布。
>
> 经过search-first核实，现装libuipc Python无Gent/Ogden solid绑定、无Python GPU本构回调；本机nvcc无PATH但VS C++/CMake已安装D:/VS2022BuildTools。选择仅做FEBio官方MIT源码的隔离材料/接触能力检查，不已决定换整套求解器、更不另开用户入口/复用旧solver。官方binary网站需登录，GitHub v4.13无assets，故源码构建。已clone官方tagv4.13/commit32ae206ff4881dfb54f62296cd1558e58ed9fcc6到Temp/febio-material-probe-4.13。当前后台build shell `sh_22b154c68001dXU6eipa3fRrWY`，launcher Temp/pelvic-build-febio-probe.py，使用VS2022 x64/CMake Release、optional deps全OFF、并发限制4projects/2cl。精确命令/源码MITlicense/launcher已写`models/pelvic-rebuild/output/febio-material-capability/`，日志build.log，完成build-report.json。等通知不轮询/重复。仅Skyline solver，不能据此上87万tet全模型，需后续稀疏求解性能验证。
>
> 独立`models/pelvic-rebuild/febio_material_probe.py`及27-node/8-hex Ogden m2/m6加载卸载小样XML已准备（coupon-inputs）；自由中心节点，G.02MPa/c1=2G/k对应nu.49，独立闭式剪应力/能量/体积/中心/归零检验，非盆腔参数标定。脚本实际prepare-only及Ruff通过；尚未运行新后端材料小样。build若过→`py -3.12 models/pelvic-rebuild/febio_material_probe.py --label ogden-coupon-run01`，失败查原生日志不放宽analytic门，重复必须新label；过后先small contact test再决定导入现有mesh。详细证据/待办`docs/research/pelvic-material-capability-20261130.md`。原3027旧962帧服务shell sh_22acc010e0013YBQIJklKFuIWT保留，整体NOT ACCEPTED。

> 2026-11-30 当前最新试算/失败结论：`rounded-entry05-refined-load-probe`正常code1，2951.35s计算，108姿态/native107/time0.67265625已提交；最终错误是`Inverted tetrahedron: reproductive`，被拒步minJ=-.00134640，非本次末步CCD失败。独立重放末步endpoint无交、整段10nm CCD通过；此前仍有10次CCD缩步。最后已提交阴道minJ=.00820550/strain3.31025/利用率2.75854，会阴利用率1.79682，不能接受。局部细化单独未解决塌陷。精确共同handle31.79904mm/time.62s时，细网格nu.45阴道minJ=.379162/strain.729542；原粗网格nu.45为.487655/.671063，仍无收敛改善证明。真实8图诊断完成/入口图已看，未发布。
>
> 当前唯一后台改为组合对照`rounded-entry05-refined-bulk49-load-probe`，shell `sh_22af6d6490013NqHLBJiCveuv5`/PID61652。runtime=`models/pelvic-rebuild/output/rounded-entry05-quality-refinement/runtime-bulk49`，实体该runtime/output/同label，主output同label.log；结束建公共junction/process.json。仅在既有质量限制细网格上对vagina/perineum使用与前次相同nu.49、E调整保持mu；网格/其余材料/锚点/原道具/运动/独立CCD完全同源，JSON SHA `a17d425c27c3f77daf0b0be506c01bf0c863c231023861bc8de6abf94ef6fb74`。自己的refined-bulk49-rest.02通过（native无错警/漂移），不复用旧材料状态。加载目标先0.68s；78.125µs最小步不变。launcher为Temp/pelvic-run-refined-bulk49.py，归档runtime/probe-launcher.py及provenance；它只读捕获native frame_stats，复用原求解函数，并在原独立CCD通过但既有逐区域strainLimit超标时提前报错停止。原物理方程/源码不改，门加强不放松；只在global strain超过最小区域limit时精确重算逐cell SVD。新输入args diagnostic_strain_stop=true明确记录，wrapper说明写启动归档及结束output。等通知，不轮询重复。结果先report/strain-stop/native stats/区域诊断及实际截图；区间通过不等于模型或完整周期完成。原3027旧962帧服务保持，整体NOT ACCEPTED。

> 2026-11-30 查看服务超时已恢复：原server shell `sh_22a5dd61800106QtTLndoqsmNF`因7200s时限退出143。确认3027拒绝连接后，用同一serve.mjs重启，当前server shell `sh_22acc010e0013YBQIJklKFuIWT`/PID6740/时限86400000ms。未改发布数据或加载试算。实际HTTP preview仍962帧/playback-baseline/整体acceptance=false，且HTTP/local哈希匹配。`py -3.12 .../pelvic-check-restarted-viewer.py`桌面/手机完整播放、五阶段、暂停/步进/拖动/复位通过，零页面错误；证据独立保存`models/pelvic-rebuild/output/server-restart-check-20261130/viewer-check.json`。物理试算仍等`sh_22ac61d1a001h60loyYpeLYf2n`完成通知，未轮询或重复。

> 2026-11-30 当前唯一新后台：`rounded-entry05-refined-load-probe`，shell `sh_22ac61d1a001h60loyYpeLYf2n`，0.70s/原款S手柄60mm目标/LinearBVH/100µm mesh-aware barrier/负kappa/CFL/min dt78.125µs，从自身refined-rest.02续算。实体`models/pelvic-rebuild/output/rounded-entry05-quality-refinement/runtime/output/rounded-entry05-refined-load-probe`，主output同label.log；wrapper结束建公共junction并写process.json。等通知，不轮询/重复。加载结果待定，未改变3027旧962帧播放。
>
> 新候选只做已审核05原网格入口局部保形细化，不使用nu.49材料：所有原顶点、外表面、材料界面/分区体积、固定点、其他器官、原道具不变；原nu.45材料、求解源码、驱动与独立CCD不变。首次普通边星分割候选`rounded-entry05-local-refinement`虽保形/闭合/正体积/无交，但min quality降.157223→.101532，拒绝试算；构建report曾因numpy.bool序列化失败，几何已保存，补做独立静态验证后明确passed=false，未重复整个构建。改为每条边分割前检查全部邻接子tet质量，第三轮跳过8条恶化边，得到`rounded-entry05-quality-refinement`：生殖组织117496顶点/577060tet，min quality保持.157222758，1%分位.541747。全部61450原始表面facet覆盖验证，最大法向误差6.74e-19m/面积相对误差1.93e-15；各材料体积守恒/共享节点/锚点/其余器官不变，独立静态检查全过。代码与验证归档候选reproduce.py/verify-static.py。新runtime网格SHA c0b319f9e1fdc1372239e1de96cf0e43aa01a3699246e6daf11bde4af432c227，原生refined-rest.02通过，无漂移/错警，contactActivation组织100µm/prop54.1678µm同原；不复用旧网格native状态。完成后report→diagnose_material/contact→匹配实际推进量audit→inspect_motion实际多角度，若过再同runtime续hold/退出恢复，不能把静态当修好。
>
> 细时间步短诊断已结束：78.125µs失败时组织步幅.392562mm；39.0625µs时步幅.183613mm并通过独立CCD一个有效步（100姿态/native99/time.6451171875）。按设计随后主动停止，report仍false、error明确Diagnostic stop，不是完整interval通过；局部maxStrain1.29908仍超阴道1.2，不靠缩步放行。材料nu.49对照不作为修复采用。严格相同行程31.79904mm比较/超出记录目标40mm实测拒绝已过，定向Ruff通过。原生clock/比较脚本均已归档。保存CAD与网格的直接分区bbox/volume一致性未证实，相关只读inspection留存；本候选直接分割冻结JSON，未将该CAD重生成网格冒充同形。整体NOT ACCEPTED。

> 2026-11-30 材料对照已失败，最新短诊断待通知：`rounded-entry05-bulk49-load-probe`正常code1，report false，99姿态/native98/time0.645078125，517.83s计算/min dt78.125µs后CCD失败，零source漂移。两对阴道前壁/prop零间隔边边穿越，最早toi.0875534，端点仍无交。末态手柄34.0460mm/入口漂移1.37696mm，阴道minJ.638723但strain利用率1.17185；不能接受。`matched-comparison.json`在runtime-bulk49-sensitivity：严格共同手柄31.79904mm/time.62s，原材料vagina minJ.487655/maxStrain.671063/入口漂移.803571mm，新材料minJ.765953/maxStrain.791516/入口漂移.834146mm；减轻压缩但剪切/拉伸升高，不是整体改善。8张实际诊断捕获无页面错误，入口/侧剖已查看。新diagnose_material支持--at-handle并拒绝未达到的比较目标，保留实际选中行程。
>
> `native-variable-clock-20261130-checked/report.json`实跑dt.01/.001/78.125µs/.0025自由落体，原生BDF1质心与解析误差≤1.43e-14m、回退精确还原所存坐标、重试差≤3.47e-18m，无native错误。首次小样错误地把微小材料松弛当回退误差，原记录保留；修正为比较真实dump前坐标后通过，不能拿首次假阴性宣称原生回退坏。`rounded-entry05-bulk49-native-stats`从最后检查点重放一次失败步，原生48 Newton/1124 linear iterations，converged/completed=true，无迭代limit，last CCD/CFL/alpha均1，但独立整帧CCD仍拒绝。只加只读Engine.frame_stats wrapper，物理源码不变。下一步不是再调材料。
>
> 当前后台仅短诊断`rounded-entry05-bulk49-fine-step-diagnostic`，shell `sh_22abba91e001jMUh1GteP531Ez`，仍同runtime从native98接着尝试，将min dt降至0.30517578125µs，只找第一个独立CCD通过小步后主动以异常停止，最终report保持false、不伪装完成interval。记录每次dt、各body步幅、原生收敛，判断步幅/路径随细分是否收敛；不是新长周期。等通知勿轮询/重复。脚本Temp/pelvic-native-frame-stats.py --fine-step；结果实体runtime-bulk49-sensitivity/output/该label，未建公共junction。原3027旧962帧继续保留，整体NOT ACCEPTED。

> 2026-11-30 当前权威状态（取代下方旧“当前后台/页面静态”）：Linear-BVH加载对照已正常结束(code1)，最终report.accepted=false，不是再次0xc0000409；183姿态/native182/time0.690859375s，1485.30s计算，最小dt78.125µs后独立CCD拒绝。`diagnose_contact.py --primitives`确认reproductive边179/180与prop全局125772/125843零间隔跨帧穿越（toi0.143109），端点无交且两端间隙约1.12/1.19µm。末态手柄38.0873mm/尖端35.0769mm/入口漂移2.3218mm，仅部分加载，不与旧满程比较。新增`diagnose_material.py`实测入口前壁阴道单元115112的J=0.0887992、初始mean ratio0.758907，31单元J<0.5；阴道总体积0.996436，所以是局部塌陷。会阴strain利用率1.24382、阴道1.03330，不能发布。已看真实侧剖截图。
>
> 已安装StableNeoHookean文档明确SNK1系数lambda=lambda_L+mu_L，现有换算正确。实跑原生压缩小样nu0.45/0.49、相同剪切刚度和0.9N载荷，体积比分别0.288185/0.846471，与独立解析平衡误差3.37e-6/2.49e-8，无原生错警；证据`models/pelvic-rebuild/output/bulk-sensitivity-coupon-20261130/report.json`。隔离`rounded-entry05-classified/runtime-bulk49-sensitivity`只改JSON中vagina/perineum的泊松比至0.49并调整E维持mu不变，其他材料、几何、原道具、求解源码、运动和独立CCD全不变；不复用旧材料native状态。0.02s静止通过。当前唯一新试算`rounded-entry05-bulk49-load-probe`，shell `sh_22aacc511001HYz16tKMo3pmXV`，从候选自身rest续到0.72s；实体在此runtime/output/同label，主output/同label.log，结束wrapper建公共junction。等通知、不轮询/重复。完成先report、diagnose_material/contact、同等手柄38.0873mm审计和实际多角度，再决定加载保持；若仍失败，不能弱化检查。nu0.49仅材料敏感性候选，线性四面体可能体积锁死，尚未校准或证明改善。
>
> 原3027已恢复旧版962帧；本轮HTTP实读preview.frameCount=962/delivery.kind=playback-baseline/modelAndMotionAccepted=false，HTTP与本地preview哈希匹配。必须保留原地址可用播放；本轮未替换发布数据。此前沿用静态状态的说法已纠正。工作区无Git；CRG仅覆盖无关9节点，不能提供本模块结构覆盖证据；新诊断定向Ruff通过。整体需求NOT ACCEPTED。

> 2026-11-30 最新阻塞/对照：05 hold进程退出0xc0000409，无最终report；65姿态/native64/time0.585s已提交。阶段跟踪最后停在原生`world.advance()`，还未到该帧Python retrieve/独立CCD，因此当前异常在原生执行路径。System日志（非Application）查询成功，在最后跟踪UTC03:36:54后约39–70秒有nvlddmkm 13/153，数据含`SKEDCHECK05_LOCAL_MEMORY_TOTAL_SIZE failed`；证据`output/rounded-entry05-driver-evidence.json`，不能据此认定唯一故障内核。RTX4060/8GB/driver610.88。只读下载官方libuipc源码到Temp供核查，证实原生`linear_bvh`入口且安装DLL含该实现。隔离比较runtime `output/rounded-entry05-classified/runtime-linear-bvh`仅新增collision-method选择/禁止跨实现续算，原网格材料驱动contact参数不变；0.02s原生rest通过，engine/systems.json明确LBVHSimplexTrajectoryFilter valid=true，同实现可读checkpoint、跨实现续算实测拒绝，定向Ruff通过。当前后台`rounded-entry05-linear-bvh-hold-60mm`，shell `sh_22a8d32e4001cUiCsJQFc3yoKx`，从此新实现rest续至1.3s，不复用旧实现缓存；实体路径上述runtime/output/该label，主日志output/该label.log，结束才建公共junction。等待通知、不轮询/重复；若通过先实际多角度+匹配行程audit，再续完整周期。主页面仍04静帧，整体NOT ACCEPTED。

> 2026-11-30 单入口播放退步已修复：按用户最新纠正，3028已关闭，原3027已恢复上一版`closed-wall-entry03-recovery-60mm`完整962姿态/7.3s，显式delivery.kind=playback-baseline/modelAndMotionAccepted=false，页面“旧版播放已恢复·效果待修正”。冻结输入hash重新校验、cycle验收/实际float32每段CCD导出重新通过；匹配静态Blender/四图已同步。备份与恢复证据在`.backup-20261130/single-viewer-playback-20261130-113346`及previous-published。桌面1440×1000/手机390×844实际从首到尾播放，五阶段、暂停/单步/拖动/速度/复位通过，零页面异常，已看截图。新增禁止静态导出覆盖已有多帧播放的保护，6项DiskTrajectoryChecks及Ruff/Oxlint通过。详细证据`docs/verification/pelvic-playback-restoration-20261130.md`。用户要同一功能在原地址修好，不能再把内部候选/第二地址当交付，也不能再次用静态候选替换可用动画。模型外观/运动修复仍NOT ACCEPTED，恢复旧版不算需求完成。另本会话consistent周期已异常退出3221226505，无最终report，不发布/不冒称成功，保留诊断前缀。其他会话的内部试算保留，继续修模型时必须保持3027播放可用。

> 2026-11-30 用户最新纠正（优先于下方试验安排）：用户强烈不满“另起炉灶/两个东西/原功能不能播放”。交付必须是原来的同一个模型与插入动画、唯一原地址3027；内部试验不再作为第二个用户入口。本代理已明确承认：将未完成新模型的1静帧替换原962帧播放是交付退步。3028测试服务已关闭。当前正在从原`closed-wall-entry03-recovery-60mm`冻结输入重新校验/导出上一版完整播放，临时恢复可用基线，显式标注“旧版播放已恢复·效果待修正”，不能冒充修复后的模型。恢复shell`sh_22a840a45001NoXPV1aS8IWV2J`，脚本`C:/Users/Administrator/AppData/Local/Temp/opencode/pelvic-restore-single-viewer.py`，先校验/导出和匹配Blender，再备份并替换原3027数据；完成后必须实际桌面手机从首到尾播放验证。prepare_view现禁止静态导出覆盖已有多帧播放（对应回归已增加）。保留其他会话/内部试算文件与作业，不重写其源码；新效果完整通过后在同一原页面整体更新。当前恢复尚待结果，不得提前声称恢复或整体完成。

> 2026-11-30 最新诊断已结束并续作：`rounded-entry05-native-trace`从原0.53s检查点推进到0.56s正常退出（code0），无新CCD拒绝、无原生错警、无输入漂移；已发生接触，末态组织峰移0.53643mm/minJ0.87149，道具minJ0.96975。此前原进程异常未在这次短段复现，原因仍未知，不能声称崩溃已修复。该短段report和原跟踪wrapper/launcher已归档；公共output同名junction已建，rest/load×4角度真实截图已完成/查看、零页面错误。当前后台`rounded-entry05-classified-hold-60mm`，shell `sh_22a74d260001FeIizdAAiL5jcS`，仍用同一不可变runtime，从native-trace续至1.3s完整加载/保持，原尺寸S/60mm/100µm/原生adaptive+CFL/最小dt78.125µs不变，仅保留Python阶段跟踪。实体目录`output/rounded-entry05-classified/runtime-mesh-locked/output/rounded-entry05-classified-hold-60mm`，日志主`output/rounded-entry05-classified-hold-60mm.log`；wrapper结束后才建公共同名junction。等通知，不轮询/重复。通过后先实际多角度与匹配行程audit，再同runtime续完整退出/恢复；页面仍04静帧，整体NOT ACCEPTED。

> 2026-11-30 05加载异常退出：`rounded-entry05-classified-load-60mm`进程退出且无最终report；54姿态/native53/time0.53s已提交，原生状态在最后提交点无错，加载尚未验证。原运行实体路径同前，公共同名junction已由wrapper创建。最新短段诊断`rounded-entry05-native-trace`正在相同冻结runtime内从0.53s续到0.56s，wrapper `C:/Users/Administrator/AppData/Local/Temp/opencode/pelvic-run-trace.py`，后台shell `sh_22a711517001zmlJ95f2MMWzsh`。它只加Python行跟踪，不改物理源码/参数；日志`output/rounded-entry05-native-trace.log`标记world.advance/retrieve、metrics、CCD和checkpoint阶段，用于定位异常发生组件。Windows近1小时Application事件未找到匹配Python/uipc/CUDA崩溃事件，不能认定GPU故障。等诊断完成通知，勿重复/轮询；若超时需区别外部终止与原生故障。页面仍04静帧，需求未完成。

> 2026-11-30 本会话续作：用户要求完成模型/接触动画。已发现另一个会话同时制作`rounded-entry05-classified`；保留其源码/输出/作业，证据不可混用。本会话durable revision04因anatomy.py漂移主动停止，193姿态/0.624609375s/native192及interruption.json保留。新`rounded-entry05-consistent`采用wall/surround内入口分别圆角后合并分区，闭合/正体积/无交，min mean ratio组织0.153887、膀胱0.298121、直肠0.338776；候选自己的9项解剖/原道具测试、0.02sCUDA静止、桌面手机静态检查及Blender/四渲染通过。主工作区38项回归/Ruff/Oxlint通过。当前本会话后台完整周期`rounded-entry05-consistent-cycle-60mm`，shell`sh_22a6b7465001p3fNXAPo3NhQnH`，7.3s/60mm，冻结runtime=`models/pelvic-rebuild/output/rounded-entry05-consistent/runtime/`。等通知，不轮询、不重复。3028测试服务shell`sh_22a6cf5db0012GA4WmueqZYHW1`指向runtime，仍静态；3027仍旧静态。新增live-prefix诊断和分离测试服务能力。完成后在冻结runtime验report→audit/inspect→verify_cycle→prepare_view→3028实际动态检查，通过后才发布。详细交接`docs/handoff/pelvic-consistent-entry-20261130.md`。整体NOT ACCEPTED，继续直到动态验收，不能把静态/回归当完成。此条只更新本会话状态，不取消其他会话的独立试算。

> 2026-11-30 最新候选：05首次1mm圆角+旧内腔分区产生约0.9µm短边，min mean-ratio0.016685，未送长算。材料分类工具改用外包络（保留master空腔）后，独立候选`output/rounded-entry05-classified/anatomy.json`通过静止闭合/正体积/无交及首次接触对象检查；组织min ratio0.157223、最短表面边0.153mm，首接触推进25.21648mm，膀胱/直肠60mm内不接触；四角度静态捕获完成，不能算运动通过。28项Python/CUDA+定向Ruff通过。主anatomy.py又有并发几何改动，保留；试算冻结的是已审核JSON网格（SHA d4eed5b617ca5346c113fb7a4883a81690264a9de0992344f787ae20946cf44b），不要求后续CAD源码快照冒充原生成版本，差异记入runtime来源说明。当前后台 `rounded-entry05-classified-load-60mm`，shell `sh_22a6af8dc0017KC0N6Cvtnm7rP`；实体目录`models/pelvic-rebuild/output/rounded-entry05-classified/runtime-mesh-locked/output/rounded-entry05-classified-load-60mm`，主日志`output/rounded-entry05-classified-load-60mm.log`。源码/网格在隔离runtime冻结，1.3s加载保持、原款S60mm、100µm mesh-aware barrier/负kappa/native CFL/78.125µs min dt，等待通知、不轮询/重复。结束后wrapper才建公共output同名junction；重启中断需找实体目录run.json/manifest。通过后先audit同等行程+inspect_motion多角度，再同runtime续算7.3s完整周期；失败不发布。3027服务仍只有04静帧，模型/动画需求NOT ACCEPTED。

> 2026-11-30 重启续作：原adaptive-cfl-cycle进程异常退出1073807364，无最终report；manifest242姿态/native241/time0.653359375，冻结输入、journal和原生文件有效。新增recover_interrupted.py补录interrupted/accepted=false/nativeStatusObserved=false；verify_cycle对未知原生状态不能判通过。真实restart-probe恢复坐标匹配并推进1步到0.6534375（243姿态）。此后主工作区resume_state/trajectory_store/simulate出现并发新改动（run.json和中断尾部处理），保留，不覆盖；普通续算因此哈希拒绝。隔离原冻结源码到`.backup-20261130/pelvic-adaptive-cfl-runtime`后，frozen-resumed在下一步同一入口边515/516与道具125701/125736零间隔CCD穿越失败，当前无正在运行求解。几何需检查入口锐切边；anatomy新增可选`--entry-radius-mm`和独立`--output`，候选05只对入口做1mm OCC相切圆角，原道具不变。后台几何构建shell `sh_22a5d1b78001LYIhF6CKfUTDMh`，输出`output/rounded-entry05-candidate`，等通知不轮询，尚未显示/试算。四项报告恢复测试和定向Ruff通过；查看服务重启shell `sh_22a5dd61800106QtTLndoqsmNF`，3027桌面手机静态实测通过，仍revision04一静帧。整体模型/动画NOT ACCEPTED。

> 2026-11-30 最新续作：旧 `supported-context04-adaptive-cfl-cycle-60mm` 已无运行进程，仅242姿态/0.653359375s/native frame241，无report.json/run.json，属中断前缀，不推测配置续算。新增启动run.json、缺最终报告时的严格续算、冻结输入校验、时间/序号校验、仅读取manifest已提交前缀、保留两代native dump、checkpoint内拒绝历史/原生状态、最终报告原子替换。33项定向Python/CUDA测试和Ruff通过；真实子进程在dump2/提交前os._exit(23)，可恢复frame1并推进。完整当前模型新rest0.02→resume0.04s通过，无输入漂移/原生告警，仅存储续算证据。当前唯一后台周期 `supported-context04-durable-cfl-cycle-60mm-20261130`，shell `sh_22a5aabb1001UzLn62MmJ5vXgV`，7.3s/60mm/mesh-aware100µm/negative kappa/native CFL，从新0.04s同源续算。等待通知，不轮询不重复；完成后report→匹配行程audit→inspect_motion多角度→verify_cycle→prepare_view/check_viewer，失败不发布。README已纠正旧“可播放/已发布”文字，页面仍静态；模型/接触动画整体NOT ACCEPTED。此条替代下方全部“当前后台”。

> 2026-11-29 最新续作：用户询问播放/何时完成后表示“好”，继续授权修复；已明确无可信完成时间、页面仅静态、需求未完成。meshbarrier100周期最终在0.710s/207步失败（计算1489.97s），独立零间隔CCD仍发现入口后侧prop/reproductive边边穿越，未发布。调查道具内部网格：原161801单元，min mean ratio0.024953，303个低于0.1；加强优化最差值不变，表面内细分候选反而min1.91e-5/cond1.14e6，两者均拒绝，原prop.json未动。build_prop现可选独立输出/参数，新增原始facet平面/覆盖验证；3项对应回归通过。新simulate参数`--contact-resistance`（负值原生自适应）、`--native-cfl`及续算参数一致性检查。原生0.02s静止adaptive-cfl-rest通过且无原生告警。当前后台 `supported-context04-adaptive-cfl-cycle-60mm`，shell `sh_227ed0988001JqPYZ1TfDNvjLb`，7.3s/60mm/mesh-aware100µm/negative kappa/native CFL，从同源rest续算；等待通知，不轮询、不重复。完成后report→匹配行程audit→inspect_motion多角度→verify/prepare/check_viewer，失败不发布。24项Python/CUDA和Ruff通过，仅工程证据。所有前条“当前后台”均已被此条取代；整体NOT ACCEPTED。

> 2026-11-29 最新求解状态：`supported-context04-load-60mm` 于0.63828125s/164有效步失败，真实入口道具-组织edge-edge跨帧穿越（两端约1.5µm间隙，零间隔CCD仍拒绝），无输入漂移。当前手柄33.439mm/尖端31.634mm/入口漂移1.219mm；旧模型同等手柄33.453mm时入口仅1.016mm，因此不能用新浅段3.9%与旧满程38.6%宣称改善，已更正。统一100µm barrier首步导致道具四面体反转，已拒绝。新增native compute_mesh_d_hat按网格限幅：组织100µm、道具54.1678µm；0.02s静止试算通过但组织有0.0048mm微小松弛，原生日志有接触阻力clamp至约1.092e10。当前新后台完整周期 `supported-context04-meshbarrier100-cycle-60mm`，shell `sh_227d3b328001y5GB20msDTuCBD`，从静止开始7.3s/60mm/`--contact-distance .0001`，等待通知，不轮询、不重复启动。新参数禁止跨源续算。完成后report→匹配行程audit→inspect_motion多角度→verify_cycle→显示导出/真实播放；失败不发布。20项Python/CUDA检查和Ruff/Oxlint通过，失败导出已实测拒绝且当前静态网页两文件哈希不变。模型/动画整体仍NOT ACCEPTED，3027仍新几何1静帧。

> 2026-11-29 继续修正状态：前壁窗已恢复，正面可见宫腔/宫颈/皱襞，去除邻近器官遮挡并修正切面法线；Blender新几何四图及静态.blend已生成。最终优化后组织mean-ratio最低0.21884、膀胱0.29128、直肠0.31796；18项定向测试、Ruff/Oxlint及桌面手机静态检查通过，仅工程证据。后台加载试算 `supported-context04-load-60mm`（1.3s/手柄60mm/最小dt78.125µs），shell `sh_227c06677001m9m4ThU6wi9guZ`，尚无完成通知；不要轮询或重复启动。完成后读report→`audit_entry_motion.py <label>`→`inspect_motion.py <label>`，后者只截取冻结轨迹诊断，不替换网页/不绕过完整周期门。确认实际入口随动与局部扩张后，再同源续算退出与恢复。当前网页仍1静帧，新服务PID13748。整体NOT ACCEPTED；周围组织截断底边仍像底座，附件和皱襞未参与力学。

> 2026-11-29 最新结论：用户再次明确“模型 和 动画效果都不对”，此前“当前交付已完成”撤回。旧 `closed-wall-entry03-recovery-60mm` 只保留工程证据：尖端推进59.908mm时入口轴向随动23.105mm，尖端相对移动入口仅12.749mm；这不是解剖路径深入长度。当前几何 `supported-context-04` 加入连续周围组织、远端固定边界和前屈子宫；静止网格/9项解剖检查通过，构建曾有1个低质量四面体警告待查。网页已替换为新几何1静帧，旧动画不再发布。真实桌面/手机静态检查通过；效果仍未验收。新前面观存在遮挡/标注及底座样支撑组织问题，正在修正；尚未计算新几何完整接触周期。不得将旧轨迹续入新网格。

> 2026-11-29 当前交付：原款 S 的闭合管壁进退演示已可播放，http://127.0.0.1:3027 。发布数据 `closed-wall-entry03-recovery-60mm`，962姿态/7.3秒/外部手柄平移60mm；cycle-check全部通过，实际WebGL二次float32后的每段CCD导出通过，16项Python/CUDA测试通过。桌面1440×1000与手机390×844均实际从首帧播放到末帧并观察到静止/加载/保持/退出/恢复五阶段，暂停/单步/拖动/复位/速度/接触及全景镜头通过，零页面异常、无自动播放。末态残移0.61186mm、速度0.38323mm/s；恢复阈值为max(0.2mm,峰值10%)和1mm/s，非精确归零。默认接触近景、0.5×、暂停0帧；全景看原尺寸220mm整件。当前物理与导出任务均已结束，只保留查看服务 `sh_2270f57b60019PoOyYY02qNISy`。最新证据 `models/pelvic-rebuild/CLOSED_WALL.md`；下面所有旧active/未完成状态均为历史。验收仅当前原款S预计算演示；23其他款循环、120mm默认行程、人体材料/支撑校准、收敛、主应用集成仍未验证，不称整个模型或项目完成。Blender下载为静态完整解剖/剖面/初始闭合装配，不是烘焙动画。用户要求此任务专注模型与插入动画，不处理游戏UI。

> 2026-11-29 最新动态进展：`closed-wall-entry03-cycle-60mm` 已完成3.3s/562帧，native errors/warnings为空、无输入漂移，五阶段与连续几何通过；`verify_cycle.py`分区应变也通过。但3.3s末组织残移7.58819mm/速度4.88827mm/s，故playbackAccepted=false。用户问功能是否完成，已明确回答“没有”，不能把interval accepted当完整功能。当前后台续作 `node models/pelvic-rebuild/run.mjs simulate.py --label closed-wall-entry03-recovery-60mm --duration 7.3 --travel .06 --min-dt .000078125 --resume closed-wall-entry03-cycle-60mm`，shell `sh_227338d5a001lMsUpK78HzMHrV`，只延长自然恢复，同源码/材料/支撑/道具运动不变。等通知→读report→verify_cycle→prepare_view --run→check_viewer实际五阶段/播放暂停拖动。GPU显示检查已补上毫米float32的二次舍入；4项连续间隔/显示导出定向测试通过。当前页面仍静态，动态播放未验收。

> 2026-11-29 当前几何已更新为 `closed-wall-entry-03`。旧 `closed-wall-disk-cycle-60mm` 在0.511875s、0.3125ms下仍有真实跨帧碰撞；保存115帧，报告/哈希/检查点完整。精查碰撞边正是尿道口(z=-14mm,y≈7.6–8mm)，原出口中心仅y≈9mm，导致道具先挂错误开口。细分续作 `closed-wall-disk-refined-60mm` 已由本代理停下并标interruption，不能算通过。新几何将尿道外口移到前方y26mm、z0处y24mm，保留原膀胱颈、完整阴道/子宫、18°道具姿态和原尺寸；位置为显式示意假设非人体校准。`check_entry_path.py`通过：首个刚性接近接触为reproductive、外部平移24.91365mm，60mm内膀胱/直肠不接触；非动态验收。新静止闭合/无交、15项Python/CUDA、桌面手机静态查看与Blender四渲染通过。最新后台任务：`node models/pelvic-rebuild/run.mjs simulate.py --label closed-wall-entry03-cycle-60mm --duration 3.3 --travel .06 --min-dt .000078125`，shell `sh_2271972d6001fbiF1Y33C8glCb`，等待完成通知，不重复启动/轮询。之后读该report→verify_cycle→prepare_view --run→check_viewer五阶段截图；失败不发布。当前页面仍1静帧。下面旧active命令均已结束/被此条取代。用户限定本任务负责闭合模型及插入动画，不管参考游戏UI。

> 2026-11-29 当前计算任务更新：`closed-wall-adaptive-60mm` 在约0.58s、组织位移约3.30mm后主机内存耗尽，最后堆叠751MiB轨迹也失败，因此无完整report/trajectory；仅原生frame249检查点，缺物理时间日志，不能猜时间续算。现已新增 `trajectory_store.py` float64逐帧落盘/NDJSON/原子manifest/memmap，`resume_state.py` 同源码几何哈希的原生断点续算，metrics分块；真实完整模型 `disk-resume-base` 到 `disk-resume-continued` 的0.02→0.04s续算通过。当前新后台任务 `node models/pelvic-rebuild/run.mjs simulate.py --label closed-wall-disk-cycle-60mm --duration 3.3 --travel .06 --resume disk-resume-continued`，shell `sh_2270c8432001MhNVmOamjZ1suq`，等待完成通知，不重复启动/轮询。`prepare_view.py`已改逐帧导出，`frame-source.js`+serve HTTP Range按需加载8帧；20次真实Range字节对比/416检查通过，15项Python/CUDA检查与桌面手机静态查看通过。当前仍1帧静态。新服务 shell `sh_2270f57b60019PoOyYY02qNISy` http://127.0.0.1:3027 。完成通知后先读新report，再`verify_cycle.py`，不得把存储/续算检查当完整运动通过。用户明确这里只负责模型/插入动画，不管游戏UI。

> 2026-11-29 当前闭环/动画续作：用户要求管壁完整一圈用于道具插入动画；随后提及参考游戏 UI，但澄清“你不要管，你这里专门做好你自己事情就好”，因此本任务专注新模型和动画，不改主应用/整体游戏 UI。默认查看改为完整环形壁透明显示 + 原款 S 初始装配，附入口近观；横截面双闭环检查通过。原款 S 仅把起始轴向间隙由8改24mm，保留原形原尺寸，避免新版尿道与旧起始位姿相交。修正 IPC Toolkit 1.6.1 默认0.8产生的起始间隙20%膨胀误判，改为绝对10nm间隔/0.1nm容差/rescale1；穿透与1nm近距回归仍拒绝。60mm加载候选在0.41s真实跨帧失败，未发布；新增 native checkpoint/rollback + dt二分，真实CUDA回退测试通过。当前后台命令 `node models/pelvic-rebuild/run.mjs simulate.py --label closed-wall-adaptive-60mm --duration 3.3 --travel .06`，shell `sh_226fb09ab001u88eVUkepg9Bs8`，等待完成通知，不要重复启动。接续需读该run/report.json，`verify_cycle.py <label>`通过后才可`prepare_view.py --run <label>`；导出还独立检查每段float32显示轨迹。11项回归+1项CUDA测试通过；桌面手机查看通过，当前仍静态1帧。`CLOSED_WALL.md`记录事实。查看服务已重启 `sh_226fd54f8001abJg3sCNlwSXeB`，http://127.0.0.1:3027 。

> 2026-11-29 当前视觉修订：用户否定第一版外形，提供四张解剖参考图，要求认真建模。`models/pelvic-rebuild` 已更新到 appearance-02：较短梨形前倾宫体、三角宫腔、宫颈/穹窿过渡、膀胱颈/尿道、弯曲直肠；双侧附件/韧带/皱襞和局部骶骨/耻骨为明确的静态参考，未参与力学。新增真实四面体切面、沿曲线的前壁解剖窗、完整外形/侧剖视图和结构标注。新网格 94,247 顶点/375,451 四面体，静止无相交且表面闭合，7 项测试通过；桌面/手机三视图通过，Blender 与三张 1100² 图已生成。查看 http://127.0.0.1:3027 。当前仍1帧静态；没有重跑/通过新几何的完整运动。第一版文件在 `.backup-20261129/pelvic-appearance-v1`，旧 final-rest/final-original-S 的冻结输入与当前几何不同。最新记录 `models/pelvic-rebuild/APPEARANCE.md`，用户尚未验收新外观。

> 2026-11-29 最新用户指令：不要再基于现有模型，要求从零重新建模、重新做。当前入口改为 `models/pelvic-rebuild/`；全新 OpenCASCADE 组织、libuipc CUDA 场景、Blender 模型和静止查看器已建立。唯一旧产品桥接为 24 款原始道具目录；新几何/求解不导入旧解剖或旧求解模块。查看地址 `http://127.0.0.1:3027`，启动 `node models/pelvic-rebuild/serve.mjs`。新静止几何、5 项回归、桌面/手机查看检查通过；原款 S 在首轮接触的跨帧检查仍失败，整体未验收。最新具体证据 `models/pelvic-rebuild/VERIFICATION.md`；接续应分析冻结的 `output/final-original-S` 第 26→27 步，不得把旧路线或静止图当成动态已修复。

> 2026-11-29 续作：独立模型新增显式 SOFA 候选配置、共用接触管线与输入哈希漂移检查。发现压缩状态下切线刚度阻尼会注入能量；Neo-Hookean + 被动质量阻尼候选的完整组织施力—恢复通过，1,000 个线性运动区段及 101 个 Blender 保存快照通过几何检查。0.001 N 接触—撤载周期在两种步长下通过；0.1 N 接触实验仍在 0.048 s 穿透失败。11 项原生回归通过。整体仍 NOT ACCEPTED，下一阻塞为较大载荷下的接触/积分可接受性，不能以小载荷通过替代原款 S 完整周期。见 `docs/evidence/pelvic-coupled-repair/sofa-contact-candidate-2026-11-29.md`。

> 2026-11-29 最新路线：独立模型位于 `models/pelvic-independent/`，用户明确授权当前代理接手实现。几何仅由声明尺寸生成，原始 24 款物体的网格校验与长度检查通过。三自由度节点、入口平面等式和原生 `diagexact` 设置使 1 秒施力—自然回弹通过，101 个保存状态独立三角形检查无自相交。原款 S 完整加载未通过：时间步细分至 0.03125 ms 后，在推进 44.896019 mm 时入口附近第 40 个单元翻转，失败帧还有 6 对边界相交。保持、退出及带载后恢复尚未验证，页面保持关闭。当前证据见该目录 `output/verification-verdict.md`；以下旧模型记录保留为历史。

> 2026-11-28 最新用户指令：按已提供的修复计划实施。ADR 0014 恢复共同约束求解、原接触/杆长/材料验收及自然卸载；替代 ADR 0013 的读数化验收、显示推离与指定回位。代码修复和真实模型验证正在进行，整体仍未通过。不得将解析测试或工作流空返回当作动画修复完成。

> 最新纠正：用户再次否定当前盆腔效果，要求先医学调研再重建。上一轮“完成/通过”不能继续用于整体效果。见 ADR 0009 及 `docs/research/pelvic-anatomy-and-accommodation.md`。当前明确未完成，不再调整停止数字来演示更深入。

## 项目目标

构建面向成年公众的 3D 健康教育 Web 原型，用医学示意动画解释：

- 肛肠异物的深度、直径与组织受压、路径偏移、撕裂和穿孔风险机制。
- 子宫异物的尺寸、路径与宫颈/子宫损伤、感染和穿孔风险机制。
- 当前交互范围为肠道和子宫；不展示独立腹部或心脏场景。

项目不是医疗设备，不诊断、不预测个体损伤概率、不提供“安全尺寸”。

## 已确认术语

| 术语         | 定义                                                                   |
| ------------ | ---------------------------------------------------------------------- |
| 公众健康教育 | 面向成年用户，非色情、非临床诊断的健康知识展示。                       |
| 肛肠模块     | 独立展示肛门、直肠、乙状结肠及邻近结构的风险机制。                     |
| 子宫模块     | 独立展示宫颈、子宫、阴道及邻近结构的风险机制。                         |
| 相对风险     | 描述某些参数变化可能增加何种风险机制，不表示个体发生概率。             |
| 机制示意     | 用动画表达组织受压、位移、撕裂或穿孔的可能机制，不是精确生物力学仿真。 |
| 安全阈值     | 本项目不输出通用“安全厘米数”或“安全直径”。                             |
| 医学示意风格 | 半透明、非写实、非色情的医学插画式 3D 表现。                           |
| 内部原型     | 仅用于团队验证，页面保留“未经临床审核”标识，不公开上线。               |
| 临床审核门禁 | 公开发布前必须由急诊、肛肠科或妇科专业人员审核医学内容。               |

## 当前阶段

- 阶段：肠道、子宫两个道具接触学习模块
- 平台：Web
- 3D 管线：Blender 制作与烘焙动画，导出 glTF；Three.js 加载与交互
- 物理：肠道保留截面膜弹性、弯曲能、摩擦估计与阻尼回弹。盆腔已用区域穹窿、分区互惠支持、宫颈—子宫实体、同图谱腹壁与整段侧壁材料储备替换早期单管/平盖模型；效果仍被否定，原款连续退出、骨骼分离、上部几何、性能与校准未完成。
- 首片：双模块页面骨架 + 肛肠单场景端到端验证（已完成）
- 当前状态：双模块保留 24 个原尺寸规格及图片。盆腔当前候选加入整段侧壁材料储备、穹窿参考驱动终点、刚体接触修正、稳定保持/回弹和腹壁位移色标。透明 M 与原款 M 的 301 帧严格数值周期均通过：模型最大推进 88.6153 mm、完整退出与静息回弹，记录耗时分别 388.72 秒和 287.90 秒。历史记录中的“透明 M 浏览器周期 644.61 秒”与当时的 2 秒/15 秒预算矛盾，已作废；现行浏览器为流式出帧 + 默认参数预计算（ADR 0013）。完整 24 规格预计算、原款浏览器周期、人体校准和用户画面验收仍未完成，整体为 NOT ACCEPTED / complete: false。
- 校准边界：内径、材料模量、壁厚、摩擦及形变上限含假设值；近邻位移为衰减耦合，不是完整三维有限元或经人体实测验证的预测。
- 最新显示：增加接触近景和通道/轴线/接触截面提示；全道具视图检查整件几何可见。反力分解为组织弹性、弯曲与摩擦；储能按实际回弹位移计，分离后接触压力归零。
- 回归恢复：一米、主体 30 mm 直杆的图谱尖端到回肠末端，1.5 米款到回肠；肠道默认显示原皮肤腹壁及鼓起/回落。复用原阻尼响应，默认按原比例显示，可选 ×5，读数为原模型位移，不新增独立腹部模块。
- 刚体修正：用户指出 135 mm 透明 M 款导致超出短件范围的夸张形变，定位为仅检查轴向投影、遗漏横向分离。现增加有限圆截面空间重叠条件，排除远处假接触，保留原尺寸。腹壁从默认 5 倍改为默认 1 倍，5 倍仅作可选观察；未将几何修复等同于人体材料校准。
- 模式一致性：修复从透明 M 135 mm 切换“全长走行示意”时重置为柔性 M 290 mm 的问题。顶部两模式共享款式/规格、接触参数、腹壁倍率、进度和播放状态；默认持续推进与全长走行使用同一求解、刚体直线姿态和组织/腹壁位移场。保留 24 个原规格、静态预览、长柔性小肠走行及原有其他教学预设。浏览器同一帧实体网格差为零、腹壁均为 8.49 mm；累计 73 项回归通过。验收见 `docs/verification/length-mode-consistency.md`。
- 上一轮实现（效果已被再次否定）：张力纤维将展开与材料拉伸分开；材料参考周长取原图谱最宽截面，约 91.1 mm，属于不随道具/进度变化的几何假设。开放内壁与求解节点一致，邻近器官局部传递；体外杆段支撑、全局杆长投影和尖端体积质量积分修正。接触接受容差仍 0.1 mm、原材料界限不变、杆长相对残差不超过 0.001。实际顶端盖接触后停止继续推进，保持与反向退出分开。ADR 0009 已撤回将这些程序改动视为效果完成的判断，原证据保留。
- 历史程序验证（非效果验收）：24 规格完整时间轴及 16 项盆腔聚焦用例通过；既有接触/共享模式 23 项通过。默认浏览器体内峰值 82.5 mm；透明 M 保留 135 mm、零弯折，峰值体内 78.5 mm，两款均触发程序顶端接触终止。透明款旧 160 次迭代预算的约 33.8 mm 数值暂停，由刚体上限增加至 320 修正；柔性仍 160，接受容差不变。用户已否定整体效果，这些数值不能用于人体容量。肠道复验网格差 0 m、腹壁同为 8.49 mm。采样容差 0.15 mm 不构成连续无穿透证明。历史工程检查通过，未运行完整 `npm test`。
- 准备体验：保留真实百分比、最近两配置/128 MiB 缓存、120 ms 输入合并、取消旧 Worker 和任务编号过滤。最终默认浏览器首次准备单次约 29.3 秒，透明 M 完整数值求解约 64 秒；更细接触已使旧 6.9/1.7 秒性能数字失效，多页同时计算可能更慢。播放/拖动不重算。主动兴奋生理、切向接触、自接触与人体校准未实现。最终验收与证据见 `docs/verification/pelvic-entry-contact.md`。
- 改方法（ADR 0013，2026-11-28）：盆腔改为“机制示意”。物理仍 19×12，显示用插值型样条细分（12→48、19→73），求解节点仍在显示面上；接触残差、杆长残差、应变与骨间距改为帧读数，只有非有限值或体积反转拒绝该帧；骨分离是每次迭代的最后投影，帧末再穷举修正；穹窿静息形状改为切线连续 Hermite；宫颈改为独立基环 + 低刚度双向柔性耦合过渡带；膀胱、直肠建粗笼并通过单侧接触参与载荷链（均为未校准假设）。浏览器取消 15 秒总预算，只保留 60 秒单帧卡死保护；默认参数优先读取带版本哈希的预计算时间轴。实测数据见 `docs/verification/pelvic-mechanism-illustration.md`。
- 医学审核：暂无；公开上线阻塞
- 最新医学复核：阴道下段、过渡区、围绕宫颈的穹窿区应分开；Douglas 腔在阴道壁/腹膜外，不是直通大通道。胃和肠腔不加入阴道路径。2018 凝胶 MRI、2016 静息 MRI、1999 小样本兴奋/进入 MRI 和 2024 脱垂患者扩张超声的条件不能混用。早期约 91.1 mm 统一材料参考、50 N/m 支持和约 82 mm 首次接触停止均未由这些资料校准；现行整壁等效周长仍是图谱几何假设。腹壁响应来自假设的体积/剪切支持场，不是实测隆起，也不能复制肠道腹壁冒充传力。
- 快通路交付（2026-11-30）：`models/pelvic-rebuild/fast_animate.py` 以准静态线弹性四面体 + 径向投影接触替代 libuipc 全程求解，7.3 秒五阶段 440 帧（含前置静止帧）80 秒算完，仍是原 3027 单服务。定位并修复五项缺陷：装配矩阵把已含完整 12×12 块的对称矩阵再叠加转置，算子在载荷下不定型；接触符号用最近面法向，长轴上产生 662/700 假阳并强制 21.7 mm 位移，改为沿轴径向轮廓表；接触用大惩罚致条件数约 1e7、CG 4000 步不收敛，改为 Dirichlet 消去；无接触时返回上一状态导致退出不回弹，改为返回静止位形；关键帧间硬吸附反转单元，改为单次推入限 1 mm + 边平滑。结果：峰值组织位移 2.34 mm、全周期 minJ 0.607、恢复位移 0.000 mm、`cycleCheck.playbackAccepted` 七项全过；`delivery.kind = mechanism-illustration`，`modelAndMotionAccepted` 仍为 false，页面保留“机制示意，不是精确仿真”。桌面 1440×1000 与移动 390×844 五阶段取帧及完整播放相位全部通过。旧 962 帧播放备份于 `output/fast-animation/previous-playback/`；验收见 `docs/verification/pelvic-fast-insertion-20261130.md`。

## 权威文档

- 需求与验收：`docs/requirements/3d-health-education.md`
- 结构化需求决定：`docs/requirements/3d-health-education.json`
- 架构与边界决定：`docs/adr/0001-public-health-education-scope.md`
- 当前双模块接触需求：`docs/requirements/bowel-uterine-contact.md`、`docs/adr/0005-shared-contact-mechanics.md`
- 当前盆腔实现与验证：`docs/adr/0008-pelvic-entry-contact.md`、`docs/verification/pelvic-entry-contact.md`
- 当前盆腔状态与重建依据：`docs/adr/0009-pelvic-evidence-reassessment.md`、`docs/research/pelvic-anatomy-and-accommodation.md`；ADR 0008 的效果完成判断已撤回。
- 当前整壁材料与制备优化：`docs/adr/0012-whole-wall-contact-preparation.md`、`docs/verification/pelvic-regional-contact.md`。
- 当前盆腔区域机制：`docs/adr/0010-pelvic-regional-contact.md`；逐迭代壁面候选检测：`docs/adr/0011-pelvic-contact-candidate-refresh.md`；阴道壁—骨骼接触：`docs/adr/0012-pelvic-wall-bone-contact.md`；机制示意改方法：`docs/adr/0013-pelvic-mechanism-illustration.md`。
- 历史四模块扩展（已被后续用户要求取代）：`docs/requirements/organ-study-expansion.md`、`docs/adr/0004-independent-organ-studies.md`
