# 本地手写字体

字体均从作者仓库或 Google Fonts 官方仓库取得，保留原始 TTF 文件，未修改字体。运行时按选择加载本地文件，不依赖在线字体服务。字体版权归各自作者所有，各自的 SIL Open Font License 1.1 原文已随项目保存。

| 字体       | 文件 / 版本                         | 风格与适用场景             | 来源                                                                        | 授权文件                         |
| ---------- | ----------------------------------- | -------------------------- | --------------------------------------------------------------------------- | -------------------------------- |
| 霞鹜文楷   | `LXGWWenKai-Regular.ttf` / 1.530    | 清楚、规整，正文基准       | [LXGW](https://github.com/lxgw/LxgwWenKai/releases/tag/v1.530)              | `OFL.txt`                        |
| 小赖字体   | `Xiaolai-Regular.ttf` / 3.126       | 日常随写，圆润、有生活感   | [LXGW](https://github.com/lxgw/kose-font/releases/tag/v3.126)               | `licenses/Xiaolai/OFL.txt`       |
| 悠哉字体   | `Yozai-Regular.ttf` / 0.868         | 松弛随笔，适合较长笔记     | [LXGW](https://github.com/lxgw/yozai-font/releases/tag/v0.868)              | `licenses/Yozai/OFL.txt`         |
| 龙藏体     | `LongCang-Regular.ttf` / 2.001      | 笔画不规则、速记感强       | [Google Fonts](https://github.com/google/fonts/tree/main/ofl/longcang)      | `licenses/longcang/OFL.txt`      |
| 志莽行书   | `ZhiMangXing-Regular.ttf` / 2.001   | 字内连笔，有毛笔行书感     | [Google Fonts](https://github.com/google/fonts/tree/main/ofl/zhimangxing)   | `licenses/zhimangxing/OFL.txt`   |
| 流江毛笔草 | `LiuJianMaoCao-Regular.ttf` / 1.003 | 草书最明显，适合短句和标题 | [Google Fonts](https://github.com/google/fonts/tree/main/ofl/liujianmaocao) | `licenses/liujianmaocao/OFL.txt` |

风格描述是本项目对实际样张的主观归纳。流江毛笔草的字体内部中文名称为「钟齐流江毛笔草体」，英文名为「Liu Jian Mao Cao」。

## 中文覆盖

本地读取各字体的 cmap 验证：文楷、小赖、悠哉各有 20,992 个 CJK 基本区汉字；龙藏、志莽、流江各有 6,763 个基本区汉字，适合常用简体。后三款遇到未收录字符会优先回退到本地霞鹜文楷，因此繁体和生僻字较多的文稿可能混用字形。

原始字体文件下载地址：

- [霞鹜文楷 TTF](https://github.com/lxgw/LxgwWenKai/releases/download/v1.530/LXGWWenKai-Regular.ttf)
- [小赖 TTF](https://github.com/lxgw/kose-font/releases/download/v3.126/Xiaolai-Regular.ttf)
- [悠哉 TTF](https://github.com/lxgw/yozai-font/releases/download/v0.868/Yozai-Regular.ttf)
- [龙藏 TTF](https://raw.githubusercontent.com/google/fonts/main/ofl/longcang/LongCang-Regular.ttf)
- [志莽 TTF](https://raw.githubusercontent.com/google/fonts/main/ofl/zhimangxing/ZhiMangXing-Regular.ttf)
- [流江 TTF](https://raw.githubusercontent.com/google/fonts/main/ofl/liujianmaocao/LiuJianMaoCao-Regular.ttf)

## 已下载文件的 SHA-256

```text
2d73eea94ad808999d90c0000c239a84a33b09d4bc6ab6c5b8bbf1eda8a7fc8b  LXGWWenKai-Regular.ttf
e2f68daf0e72777a8cf58bc83de1b98634b251e537ddbfca24b0ae50d1802da2  Xiaolai-Regular.ttf
25071998a0fe6a72f54c235e714986d259633e5ff670b1a2b5e264387f3316ac  Yozai-Regular.ttf
e5bf2c3f24ef2327c6f136d8f73e2f9dfdf44896fdbeb35a9515f44777bb91bc  LongCang-Regular.ttf
644e0cae9b40f0b10ab729a01bd32032e3973bac22be3dccae01bf6ae7fde969  ZhiMangXing-Regular.ttf
cab396b91a5b7c0b4005a35891180d06e6751f5ac261fe680aec65c1ae209033  LiuJianMaoCao-Regular.ttf
```
