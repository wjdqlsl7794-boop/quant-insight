import {relay} from '../proxy.mjs'
export default (req, res) => relay(req, res, 'style-history')
