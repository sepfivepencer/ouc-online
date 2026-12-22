// 鸟的长相和习性：按属名查，查不到再按目查。颜色是十六进制，画的时候转成线性。
// shape：sparrow 小型鸣禽 / crow 鸦科（长尾）/ dove / gull / heron / duck / swan / wader 鸻鹬 / raptor / swift / woodpecker / kingfisher / owl
// habit：ground 地上找食 / tree 树上 / swim 水面 / shore 水边 / sea 海上盘旋 / soar 高空盘旋 / air 低空来回飞
// 颜色顺序：背、腹、头、翅、嘴；size 是体长（米）

const look = (shape, habit, size, back, belly, head, wing, beak = '#3a3630', tail = back) => ({ shape, habit, size, back, belly, head, wing, beak, tail });

const GENUS = {
  // 鸦科和常见的中型鸟
  Pica: look('crow', 'ground', .46, '#15171c', '#f2f2ee', '#101216', '#1d3a5a', '#111', '#17324a'),
  Cyanopica: look('crow', 'ground', .36, '#a9a39c', '#d8d3cb', '#15161a', '#7fb0d8', '#111', '#7fb0d8'),
  Urocissa: look('crow', 'tree', .56, '#5f7fc4', '#e9e6e2', '#14151a', '#4f73c4', '#e0492f', '#6f8fd0'),
  Corvus: look('crow', 'ground', .5, '#15161a', '#191a1f', '#121317', '#17181d', '#17171a'),
  Turdus: look('sparrow', 'ground', .27, '#4a4038', '#8a7260', '#40362f', '#40372f', '#e0a52a'),
  Spodiopsar: look('sparrow', 'ground', .23, '#5d5852', '#8c8780', '#3a3834', '#4b4741', '#e58a2b'),
  Agropsar: look('sparrow', 'tree', .18, '#4b4356', '#d9d3cc', '#c9c3be', '#3a3a40'),
  Acridotheres: look('sparrow', 'ground', .26, '#17181b', '#24262a', '#121316', '#1b1c20', '#e6d8a0'),
  Sturnus: look('sparrow', 'ground', .21, '#2b2f38', '#33363e', '#25303a', '#3a3a3c', '#d9b43a'),
  Lanius: look('sparrow', 'tree', .22, '#9a6a45', '#eadcc4', '#7f7f82', '#3c342c'),
  Pycnonotus: look('sparrow', 'tree', .19, '#7b8069', '#e2e0d6', '#1f2022', '#8b8f55'),
  Upupa: look('sparrow', 'ground', .28, '#d9a878', '#e6c4a0', '#dda070', '#2a2724'),
  Eophona: look('sparrow', 'tree', .19, '#8d8172', '#c9a98a', '#191a1f', '#1c1d24', '#efb52f'),
  Coccothraustes: look('sparrow', 'tree', .18, '#8a6040', '#c79a78', '#b87a48', '#26314a', '#b9b2a6'),
  // 小型鸣禽
  Passer: look('sparrow', 'ground', .14, '#8a6240', '#d9d2c4', '#7a4a30', '#7b583a'),
  Parus: look('sparrow', 'tree', .14, '#7d8a78', '#e6e4d8', '#14161b', '#6c7a88'),
  Poecile: look('sparrow', 'tree', .12, '#8f8474', '#ddd6ca', '#17181c', '#857b6d'),
  Periparus: look('sparrow', 'tree', .11, '#5f6a72', '#e8d46a', '#14161b', '#55616a'),
  Aegithalos: look('sparrow', 'tree', .15, '#7b7680', '#e3d5cd', '#d8cfc6', '#4a4650', '#26241f', '#1f1f24'),
  Sitta: look('sparrow', 'tree', .12, '#7f93aa', '#c9a888', '#20232c', '#7185a0'),
  Chloris: look('sparrow', 'tree', .14, '#7d6a45', '#a99a55', '#8c9068', '#e3bd3a', '#d9b9a0'),
  Spinus: look('sparrow', 'tree', .12, '#8a9238', '#e8dc6a', '#3a3f22', '#37382a'),
  Fringilla: look('sparrow', 'ground', .15, '#4a3d34', '#e58f4a', '#3c3431', '#2c2a28'),
  Phoenicurus: look('sparrow', 'tree', .15, '#2c2c30', '#d9762f', '#b9b9bd', '#26262a', '#1c1c1c', '#c9662a'),
  Tarsiger: look('sparrow', 'tree', .14, '#3f6fb8', '#ebe6dc', '#3a66ac', '#40608f'),
  Larvivora: look('sparrow', 'tree', .14, '#3f6694', '#eeebe4', '#375c88', '#3c5b80'),
  Ficedula: look('sparrow', 'tree', .13, '#7f6f5f', '#e0a060', '#7a6b5c', '#5a4d42'),
  Muscicapa: look('sparrow', 'tree', .13, '#847a70', '#ddd8d0', '#7c7269', '#6b6259'),
  Phylloscopus: look('sparrow', 'tree', .1, '#7f8a4a', '#e2dfc0', '#75803f', '#6f7a40'),
  Zosterops: look('sparrow', 'tree', .11, '#8fae45', '#e6e2cc', '#94b34a', '#7f9e3e'),
  Suthora: look('sparrow', 'tree', .12, '#a87a5c', '#d9b9a2', '#b8785a', '#9a5f48'),
  Emberiza: look('sparrow', 'ground', .16, '#9a6a44', '#dcb48c', '#7d4a34', '#7b563a'),
  Schoeniclus: look('sparrow', 'ground', .15, '#8b6a48', '#e4d9b8', '#6b5a40', '#6f5438'),
  Motacilla: look('sparrow', 'ground', .19, '#6b6f75', '#f0f0ec', '#1a1b1f', '#3a3c42', '#222', '#1a1b1f'),
  Anthus: look('sparrow', 'ground', .16, '#7d7a50', '#e8e0c4', '#77734c', '#6a653f'),
  Cisticola: look('sparrow', 'tree', .1, '#a88a5a', '#e9dcc0', '#9a7c4e', '#7a6040'),
  Prinia: look('sparrow', 'tree', .13, '#9a835f', '#ded2b4', '#927b58', '#856f50'),
  Acrocephalus: look('sparrow', 'tree', .16, '#93805c', '#e4dabd', '#8c7956', '#7f6d4c'),
  Nannus: look('sparrow', 'ground', .1, '#7a5636', '#9a7350', '#74512f', '#6a4a2e'),
  // 鸽子、啄木鸟、翠鸟
  Spilopelia: look('dove', 'ground', .31, '#a08a7a', '#c3a8a2', '#b9a4a4', '#8f7868', '#33302e'),
  Streptopelia: look('dove', 'ground', .32, '#8d6f58', '#c09a90', '#a48b84', '#a5683c', '#55504c'),
  Columba: look('dove', 'ground', .33, '#8b95a2', '#8d96a2', '#4f6a70', '#a7b0bb', '#33343a'),
  Dendrocopos: look('woodpecker', 'tree', .23, '#17181c', '#e2d8c8', '#17181c', '#26272c', '#2a2a2c', '#17181c'),
  Yungipicus: look('woodpecker', 'tree', .15, '#3a3630', '#dcd0ba', '#5a554e', '#38342f'),
  Picus: look('woodpecker', 'tree', .29, '#7f9a4a', '#a9ab92', '#9aa0a0', '#87a04a', '#33332f'),
  Alcedo: look('kingfisher', 'shore', .16, '#1f8fd0', '#e0823a', '#1c7fbe', '#1a7ab0', '#1d1d1f'),
  Megaceryle: look('kingfisher', 'shore', .4, '#4a4c50', '#ecebe6', '#3d3f44', '#54565b', '#2a2a2c'),
  // 水鸟
  Aix: look('duck', 'swim', .45, '#6a5a48', '#e9e4da', '#c97a35', '#d9893f', '#c9483a'),
  Anas: look('duck', 'swim', .55, '#8a7f70', '#a89c8a', '#1f5a3c', '#7d7468', '#d3b63a'),
  Sibirionetta: look('duck', 'swim', .4, '#8a7058', '#c3aa94', '#4f6a3a', '#7c6652', '#3a3a3c'),
  Mareca: look('duck', 'swim', .5, '#8f8a84', '#cfc7bd', '#8a4a30', '#8a8580', '#7f93a3'),
  Aythya: look('duck', 'swim', .42, '#1c1d24', '#eceae6', '#241f33', '#24252b', '#7f93a3'),
  Bucephala: look('duck', 'swim', .45, '#1b1c20', '#f1f1ee', '#17352c', '#2a2b30', '#26262a'),
  Mergus: look('duck', 'swim', .62, '#24282a', '#f0ece4', '#1d4036', '#4a4f52', '#c5402e'),
  Mergellus: look('duck', 'swim', .4, '#e8e8e6', '#f3f3f1', '#ececea', '#2a2b30', '#5a5f66'),
  Tadorna: look('duck', 'swim', .62, '#d08a3f', '#d08a3f', '#e6c9a0', '#2d3330', '#1f1f21'),
  Anser: look('swan', 'swim', .85, '#8a7a68', '#c9bba6', '#7a5c44', '#7b6c5b', '#26262a'),
  Cygnus: look('swan', 'swim', 1.25, '#f2f1ec', '#f4f3ee', '#f2f1ec', '#efeee8', '#e0a02a'),
  Fulica: look('duck', 'swim', .38, '#2b2d33', '#33353b', '#1b1c21', '#2f3137', '#eeeeea'),
  Gallinula: look('duck', 'swim', .32, '#3a342c', '#3a3f4a', '#23252b', '#403a30', '#d0392a'),
  Tachybaptus: look('duck', 'swim', .26, '#5a4a3a', '#a8937a', '#6a3a28', '#54463a', '#d9cf9a'),
  Podiceps: look('duck', 'swim', .5, '#5d5148', '#eeebe4', '#e9e2d8', '#6a5d52', '#c99a8a'),
  Gavia: look('duck', 'swim', .66, '#3a3d44', '#eeeeea', '#5f646c', '#34373d', '#55595f'),
  Phalacrocorax: look('swan', 'swim', .85, '#1f2226', '#25282c', '#2a2d30', '#2e2a26', '#c9b98a'),
  Ardea: look('heron', 'shore', .95, '#8d99a6', '#e6e6e2', '#ececea', '#5f6b78', '#e0a83a'),
  Egretta: look('heron', 'shore', .6, '#f3f3f0', '#f5f5f2', '#f3f3f0', '#f1f1ee', '#26262a'),
  Nycticorax: look('heron', 'shore', .58, '#26323e', '#e2e2de', '#22303c', '#9aa2aa', '#232326'),
  Butorides: look('heron', 'shore', .45, '#4a5f5c', '#8f979a', '#23303a', '#465a56', '#33352f'),
  Botaurus: look('heron', 'shore', .38, '#b08a5a', '#e8dcc0', '#7f6040', '#a9824f', '#d9c06a'),
  // 海边
  Larus: look('gull', 'sea', .47, '#59626d', '#f4f4f1', '#f4f4f1', '#58616c', '#e8b93a', '#f0f0ed'),
  Chroicocephalus: look('gull', 'sea', .4, '#c3cad1', '#f6f6f3', '#f4f4f1', '#c1c8d0', '#c9402e', '#f3f3f0'),
  Sterna: look('gull', 'sea', .35, '#b4bdc6', '#eef0f1', '#1b1c20', '#b1bac3', '#c23a2a', '#eef0f1'),
  Gelochelidon: look('gull', 'sea', .37, '#bcc4cb', '#f1f2f2', '#1b1c20', '#b8c0c8', '#1f1f22', '#eef0f1'),
  Chlidonias: look('gull', 'sea', .24, '#3a3d44', '#26282d', '#1c1d21', '#c9cdd2', '#8a2f28', '#f0f0ee'),
  Numenius: look('wader', 'shore', .42, '#8a7658', '#e6dcc6', '#94805f', '#7b684c', '#4a3f34'),
  Tringa: look('wader', 'shore', .25, '#8d9095', '#ecebe6', '#8a8d92', '#7d8086', '#5a5648'),
  Actitis: look('wader', 'shore', .2, '#857660', '#efece4', '#80715b', '#776953'),
  Calidris: look('wader', 'shore', .16, '#a59a88', '#f1efe9', '#b0a592', '#8f8472'),
  Pluvialis: look('wader', 'shore', .29, '#8f8f8e', '#e6e4df', '#a3a29f', '#83827f'),
  Thinornis: look('wader', 'shore', .16, '#a48c68', '#f3f1ea', '#3a332b', '#977f5d'),
  Haematopus: look('wader', 'shore', .44, '#1b1c20', '#f1f1ee', '#1b1c20', '#232429', '#e0502c'),
  // 天上
  Hirundo: look('swift', 'air', .18, '#1f3358', '#ece4d8', '#7a3426', '#1c2d4c'),
  Cecropis: look('swift', 'air', .18, '#22365a', '#dcc4a4', '#b06038', '#1f3050'),
  Riparia: look('swift', 'air', .13, '#8c7a66', '#efece5', '#86745f', '#7a6955'),
  Apus: look('swift', 'air', .17, '#33302c', '#38342f', '#3a362f', '#2d2a27'),
  Falco: look('raptor', 'soar', .33, '#a5623a', '#dcc09a', '#7f8490', '#8a5030', '#4a4c50'),
  Accipiter: look('raptor', 'soar', .35, '#5f6670', '#d8c4b0', '#5a616b', '#565d67', '#33353a'),
  Buteo: look('raptor', 'soar', .55, '#6f5338', '#d3bb98', '#8a6a48', '#5f4730', '#33302c'),
  Pernis: look('raptor', 'soar', .6, '#5c4632', '#a88660', '#6f6a66', '#54402e', '#2f2d2a'),
  Milvus: look('raptor', 'soar', .6, '#5a4230', '#7a5c42', '#6a5342', '#4d3828', '#2f2d2a'),
  Otus: look('owl', 'tree', .19, '#8a7258', '#b09a7e', '#84705a', '#7b654e'),
  Athene: look('owl', 'tree', .23, '#7d6248', '#d6c6aa', '#7f664c', '#745a42')
};

/** iNaturalist 的目编号 -> 代表性的长相，给没收录的属用 */
const ORDER = {
  7251: GENUS.Muscicapa, 6888: GENUS.Mareca, 2708: GENUS.Columba, 17550: GENUS.Dendrocopos, 71261: GENUS.Buteo, 67570: GENUS.Falco, 67561: GENUS.Tringa,
  67566: GENUS.Egretta, 4: GENUS.Fulica, 71268: GENUS.Phalacrocorax, 67563: GENUS.Podiceps, 1583761: GENUS.Apus, 2114: GENUS.Alcedo, 19350: GENUS.Athene,
  18874: look('dove', 'tree', .3, '#4f9a3a', '#7fc04a', '#5fae40', '#3f8636', '#d9b9a0')
};

const SPECIES = { // 同一属里差别大的
  'Cygnus atratus': { back: '#1e1f23', belly: '#232428', head: '#1b1c20', wing: '#26272c', beak: '#c9362a', tail: '#1e1f23' },
  'Anas zonorhyncha': { head: '#8a7a62' }, 'Anas crecca': { size: .36, head: '#8a4a2c', beak: '#3a3a3c' },
  'Turdus mandarinus': { back: '#17171a', belly: '#1f1f22', head: '#141417', wing: '#18181b', tail: '#141417', beak: '#eab02e' },
  'Turdus naumanni': { belly: '#c98a5c', back: '#7a6654', head: '#8a7462' }, 'Turdus eunomus': { belly: '#a99a88' }, 'Turdus hortulorum': { back: '#6f757a', head: '#6c7277', belly: '#d58a4a' },
  'Larus mongolicus': { back: '#a3adb8', wing: '#a1abb6', size: .6 }, 'Corvus frugilegus': { beak: '#b9b4ab' }, 'Emberiza cioides': {}
};

/** @param {{latin:string, orders?:number[]}} bird @returns 没有合适的长相时返回 null（不画） */
export function lookOf({ latin, orders = [] }) {
  const base = GENUS[latin.split(' ')[0]] ?? orders.map((o) => ORDER[o]).find(Boolean);
  return base ? { ...base, ...SPECIES[latin.split(' ').slice(0, 2).join(' ')] } : null;
}
