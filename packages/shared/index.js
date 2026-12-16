'use strict';

const constants = require('./constants');
const money = require('./money');
const pricing = require('./pricing');
const cart = require('./cart');
const orderRules = require('./order-rules');
const orderService = require('./order-service');
const orderDisplay = require('./order-display');
const demoOrders = require('./demo-orders');
const delivery = require('./delivery');
const spec = require('./spec');
const seed = require('./seed');

module.exports = Object.assign({}, constants, money, pricing, cart, orderRules, orderService, orderDisplay, demoOrders, delivery, spec, seed);
