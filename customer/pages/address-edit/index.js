const shared = require('../../lib/shared/index');
const store = require('../../lib/store');

function toRad(deg) {
  return (deg * Math.PI) / 180;
}

function haversineKm(lat1, lng1, lat2, lng2) {
  const R = 6371;
  const dLat = toRad(Number(lat2) - Number(lat1));
  const dLng = toRad(Number(lng2) - Number(lng1));
  const a = Math.sin(dLat / 2) * Math.sin(dLat / 2) + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
  return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

Page({
  data: {
    isEdit: false,
    form: { id: '', name: '', phone: '', area: '', detail: '', distKm: '2.0', isDefault: false },
    errorText: '',
    canDelete: false,
  },

  onLoad(options) {
    const id = options && options.id;
    if (id) {
      const addr = store.getAddress(id);
      if (addr) {
        this.setData({
          isEdit: true,
          canDelete: true,
          form: {
            id: addr.id,
            name: addr.name,
            phone: addr.phone,
            area: addr.area,
            detail: addr.detail,
            distKm: String(addr.distKm),
            isDefault: !!addr.isDefault,
          },
        });
        return;
      }
    }
    const user = store.load().user;
    this.setData({
      form: {
        id: '',
        name: user.loggedIn ? user.name : '',
        phone: user.loggedIn ? user.phone : '',
        area: '',
        detail: '',
        distKm: '2.0',
        isDefault: false,
      },
    });
  },

  patchForm(patch) {
    this.setData({ form: Object.assign({}, this.data.form, patch), errorText: '' });
  },

  onFieldInput(e) {
    const field = e.currentTarget.dataset.field;
    if (!field) return;
    this.patchForm({ [field]: e.detail.value });
  },

  onDefaultChange(e) {
    this.patchForm({ isDefault: !!e.detail.value });
  },

  onMapPick() {
    const shop = store.load().shop;
    if (!wx.chooseLocation) {
      this.setData({ errorText: '当前环境不支持地图选点，请手动填写地址与距离' });
      return;
    }
    const form = this.data.form;
    wx.chooseLocation({
      latitude: shop.location.latitude,
      longitude: shop.location.longitude,
      success: (res) => {
        const d = haversineKm(shop.location.latitude, shop.location.longitude, res.latitude, res.longitude);
        const dist = Math.max(0.1, Math.round(d * 10) / 10);
        this.setData({
          form: Object.assign({}, this.formFromData(), {
            distKm: String(dist),
            detail: res.name ? `${res.name}${res.address ? '（' + res.address + '）' : ''}` : res.address || this.data.form.detail,
          }),
          errorText: '',
        });
      },
      fail: () => {
        this.setData({ errorText: '地图选点未完成（开发者工具可能不支持定位），可手动填写地址与距离' });
      },
    });
  },

  formFromData() {
    return Object.assign({}, this.data.form);
  },

  validate() {
    const f = this.data.form;
    const name = String(f.name || '').trim();
    const phone = String(f.phone || '').replace(/\s/g, '');
    const area = String(f.area || '').trim();
    const detail = String(f.detail || '').trim();
    const dist = Number(f.distKm);

    if (!name) return { error: '请填写联系人姓名' };
    if (name.length > 12) return { error: '联系人姓名最多 12 个字' };
    if (!/^1\d{10}$/.test(phone)) return { error: '请填写 11 位手机号' };
    if (!area) return { error: '请填写所在区域（如：城中区）' };
    if (area.length > 10) return { error: '所在区域最多 10 个字' };
    if (detail.length < 2) return { error: '请填写详细地址（不少于 2 个字）' };
    if (detail.length > 60) return { error: '详细地址最多 60 个字' };
    if (!isFinite(dist) || dist <= 0) return { error: '请填写正确的配送距离' };
    if (dist > 30) return { error: '演示距离请填写 30 km 以内的数值' };
    return {
      value: {
        id: f.id || '',
        name,
        phone,
        area,
        detail,
        distKm: Math.round(dist * 10) / 10,
        isDefault: !!f.isDefault,
      },
    };
  },

  onSave() {
    const res = this.validate();
    if (res.error) {
      this.setData({ errorText: res.error });
      return;
    }
    const db = store.load();
    const payload = Object.assign({}, res.value);
    if (!payload.id && !db.addresses.length) payload.isDefault = true;
    if (db.addresses.length >= 20 && !payload.id) {
      this.setData({ errorText: '最多保存 20 个收货地址，请先删除不用的地址' });
      return;
    }
    store.upsertAddress(payload);
    wx.navigateBack({
      fail() {
        wx.redirectTo({ url: '/pages/address/index' });
      },
    });
  },

  onDelete() {
    const id = this.data.form.id;
    if (!id) return;
    wx.showModal({
      title: '删除地址',
      content: '确定删除这个收货地址吗？',
      confirmText: '删除',
      confirmColor: '#E5484D',
      success: (res) => {
        if (!res.confirm) return;
        store.removeAddress(id);
        wx.navigateBack({
          fail() {
            wx.redirectTo({ url: '/pages/address/index' });
          },
        });
      },
    });
  },
});
