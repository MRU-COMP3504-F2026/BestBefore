import { useState, useEffect, useRef } from 'react'
import { useNavigate } from 'react-router-dom'
import Button from '../components/Button'
import InventoryList from '../components/InventoryList'
import PageHeader from '../components/PageHeader'
import { ChevronDownIcon, PlusIcon, TrashIcon } from '../components/icons'
import { expiryTone, useInventory } from '../lib/inventoryApi'
import '../styles/ItemsPage.css'

// The filters match the card colours: red is expired, amber is expiring soon.
const FILTER_TONE = { Expired: 'red', 'Expiring-Soon': 'amber' } as const

export default function ItemsPage() {
  const navigate = useNavigate()
  const { data } = useInventory()

  const [activeFilter, setActiveFilter] = useState<'All' | 'Expired' | 'Expiring-Soon'>('All')
  const [sortOption, setSortOption] = useState<'expiry-asc' | 'expiry-desc' | 'alpha' | 'newest' | 'oldest'>('expiry-asc')
  
  const [isOpen, setIsOpen] = useState(false)
  const dropdownRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      if (dropdownRef.current && !dropdownRef.current.contains(event.target as Node)) {
        setIsOpen(false);
      }
    }
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  useEffect(() => {
    document.title = 'BestBefore | My Inventory'
  }, [])

  // filter
  let processedData = data || [];
  if (data) {
    processedData = data.filter((item) => {
      if (activeFilter === 'All') return true;
      return expiryTone(item.bestBefore) === FILTER_TONE[activeFilter];
    });

    // sort
    processedData.sort((a, b) => {
      switch (sortOption) {
        case 'expiry-asc':
          return new Date(a.bestBefore).getTime() - new Date(b.bestBefore).getTime();
        case 'expiry-desc':
          return new Date(b.bestBefore).getTime() - new Date(a.bestBefore).getTime();
        case 'alpha':
          return a.name.localeCompare(b.name);
        case 'newest':
          return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
        case 'oldest':
          return new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime();
        default:
          return 0;
      }
    });
  }

  // Helper to show the right text on the dropdown button
  const getDropdownLabel = () => {
    if (activeFilter !== 'All') return activeFilter === 'Expiring-Soon' ? 'Expiring Soon' : activeFilter;
    switch (sortOption) {
      case 'expiry-asc': return 'Expiry (Soonest)';
      case 'expiry-desc': return 'Expiry (Latest)';
      case 'alpha': return 'Name (A-Z)';
      case 'newest': return 'Recently Added';
      case 'oldest': return 'Oldest Added';
      default: return 'Sort & Filter';
    }
  }

  const filters = [
    { value: 'All', label: 'All Items' },
    { value: 'Expired', label: 'Expired' },
    { value: 'Expiring-Soon', label: 'Expiring Soon' },
  ] as const
  const sorts = [
    { value: 'expiry-asc', label: 'Expiry (Soonest)' },
    { value: 'expiry-desc', label: 'Expiry (Latest)' },
    { value: 'alpha', label: 'Name (A-Z)' },
    { value: 'newest', label: 'Recently Added' },
    { value: 'oldest', label: 'Oldest Added' },
  ] as const

  return (
    <div className="items">
      <PageHeader title="My Items" />

      <Button icon={<PlusIcon />} onClick={() => navigate('/scan')}>
        Add Item
      </Button>

      {/* List controls: how the list is shown, and the one way to clear several items. */}
      <div className="items-toolbar">
        <div className="custom-dropdown-container" ref={dropdownRef}>
          <button
            type="button"
            id="items-view-label"
            className="dropdown-toggle"
            aria-haspopup="menu"
            aria-expanded={isOpen}
            onClick={() => setIsOpen(!isOpen)}
          >
            <span className="filter-label" aria-hidden="true">
              View
            </span>
            {getDropdownLabel()}
            <ChevronDownIcon className={`chevron ${isOpen ? 'open' : ''}`} />
          </button>

          {isOpen && (
            <ul className="dropdown-menu" role="menu" aria-labelledby="items-view-label">
              <li className="dropdown-header" role="presentation">Filter</li>
              {filters.map((filter) => (
                <li key={filter.value} role="none">
                  <button
                    type="button"
                    role="menuitemradio"
                    aria-checked={activeFilter === filter.value}
                    className={activeFilter === filter.value ? 'active' : ''}
                    onClick={() => {
                      setActiveFilter(filter.value)
                      setIsOpen(false)
                    }}
                  >
                    {filter.label}
                  </button>
                </li>
              ))}

              <li className="dropdown-divider" role="separator"></li>

              <li className="dropdown-header" role="presentation">Sort By</li>
              {sorts.map((sort) => {
                const checked = sortOption === sort.value && activeFilter === 'All'
                return (
                  <li key={sort.value} role="none">
                    <button
                      type="button"
                      role="menuitemradio"
                      aria-checked={checked}
                      className={checked ? 'active' : ''}
                      onClick={() => {
                        setSortOption(sort.value)
                        setActiveFilter('All')
                        setIsOpen(false)
                      }}
                    >
                      {sort.label}
                    </button>
                  </li>
                )
              })}
            </ul>
          )}
        </div>

        <button type="button" className="items-remove" onClick={() => navigate('/items/remove')}>
          <TrashIcon />
          Remove Items
        </button>
      </div>

      <InventoryList
        className="items-list"
        removeExpired
        data={processedData}
        activeFilter={`${activeFilter}-${sortOption}`} // Resets animation when sort changes
      />
    </div>
  )
}