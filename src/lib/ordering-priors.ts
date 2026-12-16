/**
 * Editorial ordering priors for categories, filter controls and filter options.
 *
 * Upstream `rank` values are inconsistent (many options share rank 0, category
 * ranks are mostly alphabetical), and upstream exposes no facet counts. These
 * priors encode product judgement only: what is usually most relevant/related
 * first. They are never shown as counts or market statistics, and unknown IDs or
 * labels always fall back to deterministic upstream order.
 */

/**
 * Ordered level-2 child IDs for each top-level branch. Children not listed
 * (or deeper levels) fall back to low-priority-label demotion, then upstream rank.
 */
export const CATEGORY_CHILD_ORDER: Readonly<Record<number, readonly number[]>> = {
  // Motor vehicles: cars → motorcycles → vans/trucks → parts/services → other
  1: [24, 23, 20, 27, 22, 10046, 30, 28, 21, 29, 31, 32, 33, 34, 103, 10135, 10150, 140],
  // Property: apartments → houses → land → rooms → commercial → other
  157: [159, 158, 160, 173, 161, 176, 167, 168, 172, 174, 10000, 177, 175, 2441],
  // Home & garden: rooms → appliances → furniture → house works → garden → other
  189: [
    190, 191, 192, 193, 197, 202, 196, 195, 200, 198, 199, 204, 203, 205, 206, 210, 201, 208, 209,
    211, 207, 10057, 10142, 10012, 212,
  ],
  // Fashion: women → men → shoes → kids → accessories → other
  396: [397, 398, 399, 400, 401, 402, 403, 404, 405, 406, 407, 408],
  // Phones: phones → accessories → smartwatches → other phones → other
  558: [559, 560, 10004, 10005, 561, 562, 563],
  // Computers: laptops → desktops → tablets → parts → software → other
  580: [582, 581, 583, 584, 586, 10011, 10010, 10111, 585, 10099, 587, 588],
  // TV/photo: TVs → cameras → audio/gaming → video → accessories → other
  637: [
    638, 640, 10124, 641, 647, 648, 642, 645, 10001, 643, 649, 10003, 646, 644, 10002, 651, 655,
    650, 652, 653, 654, 656, 657,
  ],
  753: [754, 755, 756, 757, 758, 759],
  776: [777, 778, 779, 780],
  856: [857, 858, 859, 860, 861, 862, 863, 864, 10021, 865, 866],
  919: [
    920, 921, 922, 924, 925, 926, 928, 923, 10067, 927, 929, 930, 931, 934, 932, 933, 935, 936, 937,
    938,
  ],
  959: [960, 961, 962, 10013, 10014, 10015, 963],
  987: [988, 989, 994, 993, 992, 991, 990, 995],
  1019: [1020, 1021, 1022, 1023, 1024, 1025, 10020, 1026],
  1032: [1033, 10029, 10028, 10007, 1039, 1036, 1034, 1035, 1037, 10009, 10008, 1038, 1040],
  1063: [
    1064, 1067, 1069, 1068, 1070, 1074, 1077, 1071, 1065, 1066, 1075, 1076, 1072, 1073, 1081, 1078,
    1079, 1080, 1082, 1083,
  ],
  1207: [
    1208, 1209, 1210, 1211, 1212, 1213, 1223, 1220, 1222, 1229, 1224, 1225, 1226, 1227, 1228, 1214,
    1215, 1216, 1217, 1218, 1219, 1221, 1230, 1231, 1232, 10133, 10134, 1233, 1234,
  ],
  1235: [
    1236, 1237, 1238, 1242, 1243, 1246, 1244, 1245, 1240, 1239, 1241, 1247, 1248, 1251, 1250, 10018,
    10019, 1249, 1252, 1253,
  ],
  1254: [
    1322, 1323, 1324, 1325, 1326, 1327, 1328, 1329, 1330, 1331, 1332, 1333, 1334, 1335, 1336, 1337,
    1339, 1340, 1341, 1342, 1343, 1344, 1345, 1346, 1347, 1348, 1349, 1350, 1351,
  ],
  1255: [
    1302, 1303, 1304, 1305, 1306, 1307, 1308, 1309, 1310, 1311, 1312, 1313, 1314, 1315, 1316, 1317,
    1318, 1319, 1320, 1321, 2442,
  ],
  1256: [1300, 1301],
  1257: [
    1285, 1287, 1288, 1286, 1292, 1291, 1289, 1290, 1293, 1294, 1296, 1297, 1295, 1298, 10016, 1299,
  ],
  1258: [1266, 1270, 1271, 1272, 1273, 1274, 1267, 1268, 1269, 1265, 1275, 1276, 1277, 1278],
  1259: [1261, 1262, 1263, 1264],
}

/**
 * Category titles matching this folded pattern are moved to the end of sibling
 * lists (parts/accessories/equipment/other) when mixed with core categories.
 */
export const LOW_PRIORITY_CATEGORY_PATTERN =
  /ostanato|ostanati|\bdrugo\b|\bdrugi\b|\bother\b|\bmisc\b|\bdelovi\b|\bdodatoci\b|\boprema\b|\bpribor\b|\brezervni\b|\bparts?\b|accessor|spare|equipment/

export interface FilterPriority {
  /** Full control order (keys as in normalized schema, ranges use `f<id>_from`). */
  order: readonly string[]
  /** Controls shown in the primary group; everything else collapses under "more". */
  primary: readonly string[]
}

/** Curated control importance per rich category (keys not present are skipped). */
export const FILTER_PRIORITY: Readonly<Record<number, FilterPriority>> = {
  24: {
    order: [
      'f31',
      'f32',
      'f38',
      'f35',
      'f37',
      'f33_from',
      'f36_from',
      'f10016_from',
      'f138',
      'f10042',
      'f10001',
    ],
    primary: ['f31', 'f32', 'f33_from', 'f36_from'],
  },
  23: {
    order: ['f131', 'f133', 'f134_from', 'f135_from'],
    primary: ['f131', 'f133', 'f134_from', 'f135_from'],
  },
  158: {
    order: ['f10017', 'f10018', 'f42_from', 'f41_from', 'f10028', 'f44', 'f43'],
    primary: ['f10017', 'f10018', 'f42_from', 'f41_from', 'f10028'],
  },
  159: {
    order: ['f10029', 'f10030', 'f46_from', 'f45_from', 'f48_from', 'f10040', 'f47'],
    primary: ['f10029', 'f10030', 'f46_from', 'f45_from', 'f48_from'],
  },
  160: {
    order: ['f49_from', 'f50_from', 'f52'],
    primary: ['f49_from', 'f50_from'],
  },
  161: {
    order: ['f53_from', 'f54_from', 'f56', 'f55'],
    primary: ['f53_from', 'f54_from', 'f56'],
  },
  167: {
    order: ['f57_from', 'f58_from', 'f59'],
    primary: ['f57_from', 'f58_from'],
  },
  173: {
    order: ['f88', 'f63_from'],
    primary: ['f88', 'f63_from'],
  },
  174: {
    order: ['f89_from'],
    primary: ['f89_from'],
  },
  559: {
    order: ['f39', 'f10007', 'f10041', 'f10008', 'f10006'],
    primary: ['f39', 'f10007', 'f10041', 'f10008'],
  },
  582: {
    order: ['f172', 'f10009', 'f175', 'f179', 'f10010', 'f10011', 'f173'],
    primary: ['f172', 'f10009', 'f175', 'f179', 'f10011'],
  },
  581: {
    order: ['f10012', 'f178', 'f177', 'f10013', 'f176'],
    primary: ['f10012', 'f178', 'f177'],
  },
  583: {
    order: ['f10004', 'f10005'],
    primary: ['f10004', 'f10005'],
  },
  638: {
    order: ['f183', 'f185', 'f184'],
    primary: ['f183', 'f185', 'f184'],
  },
  640: {
    order: ['f182', 'f181'],
    primary: ['f182', 'f181'],
  },
  397: {
    order: ['f139', 'f140', 'f141'],
    primary: ['f139', 'f140'],
  },
  398: {
    order: ['f142', 'f143', 'f144'],
    primary: ['f142', 'f143'],
  },
  399: {
    order: ['f145', 'f146', 'f147'],
    primary: ['f145', 'f146'],
  },
  400: {
    order: ['f148', 'f149', 'f150'],
    primary: ['f148', 'f149'],
  },
  401: {
    order: ['f151', 'f152', 'f153'],
    primary: ['f151', 'f152'],
  },
  402: {
    order: ['f154', 'f155', 'f156'],
    primary: ['f154', 'f155'],
  },
  403: {
    order: ['f157', 'f158', 'f159'],
    primary: ['f157', 'f158'],
  },
  404: {
    order: ['f160', 'f161', 'f162'],
    primary: ['f160', 'f161'],
  },
  1033: {
    order: ['f10043', 'f10045', 'f10046', 'f10044'],
    primary: ['f10043', 'f10045', 'f10046'],
  },
  1300: {
    order: ['f116', 'f118', 'f119', 'f120', 'f121', 'f117'],
    primary: ['f116', 'f118', 'f120'],
  },
  1301: {
    order: ['f122', 'f124', 'f125', 'f126', 'f127', 'f123'],
    primary: ['f122', 'f124', 'f126'],
  },
}

/**
 * Editorial popular tier for brand/manufacturer controls (folded labels).
 * Listed labels appear first in this order; remaining brands follow
 * alphabetically. This is a relevance prior, not a ranking or count claim.
 */
export const POPULAR_OPTION_ORDER: Readonly<Record<string, readonly string[]>> = {
  // Cars — f31
  f31: [
    'vw volkswagen',
    'mercedes-benz',
    'bmw',
    'audi',
    'opel',
    'renault',
    'ford',
    'toyota',
    'peugeot',
    'citroen',
    'skoda',
    'kia',
    'hyundai',
    'seat',
    'fiat',
    'mitsubishi',
    'nissan',
    'mazda',
    'honda',
    'dacija',
    'volvo',
    'suzuki',
    'chevrolet',
    'landrover',
    'porsche',
    'tesla',
  ],
  // Motorcycles — f131
  f131: [
    'honda',
    'yamaha',
    'suzuki',
    'kawasaki',
    'piaggio',
    'vespa',
    'kymco',
    'sym',
    'aprilia',
    'bmw',
    'ducati',
    'harley davidson',
    'ktm',
    'peugeot',
    'tomos',
  ],
  // Phones — f39
  f39: [
    'apple ( iphone)',
    'samsung',
    'xiaomi',
    'huawei',
    'honor',
    'google',
    'motorola',
    'nokia',
    'oppo',
    'lenovo',
    'lg',
    'sony',
  ],
  // Tablets — f10004
  f10004: ['apple', 'samsung', 'lenovo', 'asus', 'acer', 'microsoft', 'toshiba', 'lg', 'sony'],
  // TVs — f183
  f183: [
    'samsung',
    'lg',
    'sony',
    'philips',
    'panasonic',
    'toshiba',
    'grundig',
    'sharp',
    'hisense',
    'telefunken',
    'hitachi',
  ],
  // Cameras — f182
  f182: [
    'canon',
    'nikon',
    'sony',
    'fujifilm',
    'gopro',
    'panasonic',
    'olympus',
    'samsung',
    'casio',
    'kodak',
  ],
  // Laptops — f172
  f172: [
    'lenovo',
    'hp',
    'dell',
    'asus',
    'acer',
    'apple',
    'toshiba',
    'samsung',
    'sony',
    'fujitsu-siemens',
  ],
}
